/**
<module id="travel.trip_store" domain="dom.travel" layer="layer.data" tech="tech.node_stdlib">
  <purpose>Keep trips and chat-thread bindings in the plugin's KV storage so that every write is validated and a rejected write never changes what is stored.</purpose>
  <context>Keys: trip:&lt;id&gt; holds one trip; bind:&lt;threadId&gt; holds the trip id that thread may change (decision.personal.kv_storage). update() mutates a deep copy, validates it, and only then writes; the evidence compares the stored JSON before and after the call, read back from storage, not the in-memory copy. Ids are short random strings; trip ids are never needed by agents.</context>
  <requirements refs="spec.trip.core_model decision.personal.kv_storage"/>
  <map>
    <entry name="KvPort" kind="class">Storage port with the shape of bb.storage.kv.</entry>
    <entry name="memoryKv" kind="func">In-memory KvPort for tests and previews.</entry>
    <entry name="newId" kind="func">Short random id for trips, places and expenses.</entry>
    <entry name="NewTripInput" kind="class">Fields needed to create a trip.</entry>
    <entry name="WriteResult" kind="class">Result of a validated write.</entry>
    <entry name="TripStore" kind="class">Create, list, read, update and delete trips; bind and resolve chat threads.</entry>
  </map>
  <invariants>
    <invariant id="inv.travel.trip_store.atomic_write" checks="spec.trip.core_model" accepts="all_ok" proof="exp.trip.core_model" logs="trip.store.write"/>
  </invariants>
  <changes last="0.1.0 initial store"/>
</module>
*/
import { randomUUID } from "node:crypto";
import { moduleLogger } from "./grace-log.ts";
import { validateTrip, type Trip } from "./trip-model.ts";

const log = moduleLogger("travel.trip_store", "dom.travel", "layer.data", "lib/trip-store.ts");

export interface KvPort {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix?: string): Promise<string[]>;
}

/** In-memory KvPort; values are stored as JSON strings like the real storage. */
export function memoryKv(): KvPort {
  const data = new Map<string, string>();
  return {
    async get<T>(key: string) {
      const raw = data.get(key);
      return raw === undefined ? undefined : (JSON.parse(raw) as T);
    },
    async set(key, value) {
      data.set(key, JSON.stringify(value));
    },
    async delete(key) {
      data.delete(key);
    },
    async list(prefix = "") {
      return [...data.keys()].filter((key) => key.startsWith(prefix)).sort();
    },
  };
}

/** Short random id. */
export function newId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 8);
}

export type NewTripInput = { title: string; startDate: string; endDate: string; currency?: string };
export type WriteResult = { ok: true; trip: Trip } | { ok: false; errors: string[] };

const TRIP = "trip:";
const BIND = "bind:";

export class TripStore {
  private readonly kv: KvPort;
  private readonly now: () => string;

  constructor(kv: KvPort, now: () => string = () => new Date().toISOString()) {
    this.kv = kv;
    this.now = now;
  }

  /** All trips, newest start date first. */
  async list(): Promise<Trip[]> {
    const keys = await this.kv.list(TRIP);
    const trips: Trip[] = [];
    for (const key of keys) {
      const trip = await this.kv.get<Trip>(key);
      if (trip) trips.push(trip);
    }
    return trips.sort((a, b) => b.startDate.localeCompare(a.startDate) || a.title.localeCompare(b.title));
  }

  /** One trip or null. */
  async get(id: string): Promise<Trip | null> {
    return (await this.kv.get<Trip>(TRIP + id)) ?? null;
  }

  /** Create a validated trip. */
  async create(input: NewTripInput): Promise<WriteResult> {
    const stamp = this.now();
    const candidate = {
      id: newId(),
      title: input.title,
      startDate: input.startDate,
      endDate: input.endDate,
      currency: input.currency ?? "PLN",
      budgetMinor: null,
      origin: null,
      places: [],
      days: {},
      expenses: [],
      sections: {},
      chatThreadId: null,
      createdAt: stamp,
      updatedAt: stamp,
    };
    return this.write(candidate.id, null, candidate, "create");
  }

  /** Apply mutate to a copy of the trip; store it only when it validates. */
  async update(id: string, mutate: (draft: Trip) => void, label = "update"): Promise<WriteResult> {
    const current = await this.get(id);
    if (!current) return { ok: false, errors: [`no trip ${id}`] };
    const draft = structuredClone(current);
    try {
      mutate(draft);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return this.write(id, current, null, label, [message]);
    }
    draft.updatedAt = this.now();
    return this.write(id, current, draft, label);
  }

  private async write(id: string, before: Trip | null, candidate: unknown, label: string, preErrors?: string[]): Promise<WriteResult> {
    const beforeJson = JSON.stringify((await this.kv.get<Trip>(TRIP + id)) ?? null);
    const result: WriteResult = preErrors ? { ok: false, errors: preErrors } : validateTrip(candidate);
    if (result.ok) await this.kv.set(TRIP + id, result.trip);
    const afterJson = JSON.stringify((await this.kv.get<Trip>(TRIP + id)) ?? null);
    // Evidence: a rejected write leaves the stored bytes unchanged; an accepted write stores exactly the validated trip.
    const expectedJson = result.ok ? JSON.stringify(result.trip) : beforeJson;
    log.check("trip.store.write", {
      claim: "spec.trip.core_model",
      invariant: "inv.travel.trip_store.atomic_write",
      expectation: "exp.trip.core_model",
      value: afterJson === expectedJson,
      expected: true,
      at: "TripStore.write",
      msg: result.ok ? `Stored validated trip after ${label}.` : `Rejected ${label}; stored trip unchanged.`,
      attrs: { label, accepted: result.ok, errors: result.ok ? [] : result.errors, existed: before !== null },
    });
    return result;
  }

  /** Delete a trip and every thread binding to it. */
  async remove(id: string): Promise<boolean> {
    const existed = (await this.get(id)) !== null;
    await this.kv.delete(TRIP + id);
    for (const threadId of await this.threadsFor(id)) await this.kv.delete(BIND + threadId);
    return existed;
  }

  /** Allow threadId to change tripId (and only it). */
  async bind(threadId: string, tripId: string): Promise<void> {
    await this.kv.set(BIND + threadId, tripId);
  }

  /** Remove one thread binding. */
  async unbind(threadId: string): Promise<void> {
    await this.kv.delete(BIND + threadId);
  }

  /** The trip bound to threadId, or null. */
  async resolveByThread(threadId: string | undefined | null): Promise<Trip | null> {
    if (!threadId) return null;
    const tripId = await this.kv.get<string>(BIND + threadId);
    return tripId ? this.get(tripId) : null;
  }

  /** Thread ids bound to tripId. */
  async threadsFor(tripId: string): Promise<string[]> {
    const threads: string[] = [];
    for (const key of await this.kv.list(BIND)) {
      if ((await this.kv.get<string>(key)) === tripId) threads.push(key.slice(BIND.length));
    }
    return threads;
  }

  /** Stored JSON of every trip keyed by id, for isolation evidence. */
  async snapshot(): Promise<Map<string, string>> {
    const snapshot = new Map<string, string>();
    for (const key of await this.kv.list(TRIP)) {
      snapshot.set(key.slice(TRIP.length), JSON.stringify(await this.kv.get(key)));
    }
    return snapshot;
  }
}
