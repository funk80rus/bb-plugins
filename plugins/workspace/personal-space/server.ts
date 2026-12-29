/**
<module id="shell.server" domain="dom.platform" layer="layer.service" tech="tech.bb_plugin_sdk tech.mcp_gateway">
  <purpose>Wire the SDK-free lib modules to bb: RPC for the Personal UI, the personal CLI family for trip agents, settings, KV storage, hidden thread creation and the MCP gateway adapter.</purpose>
  <context>Gateway: no tool-call RPC exists for plugins, so tools run through the bb CLI (mcp-gateway call) with BB_THREAD_ID set to the hidden calendar service thread, after access.setThread switched gcal on for that thread (decision.cal.service_thread). The service thread is spawned once with its first message scheduled far in the future, so no agent turn ever runs in it. Trip chats are spawned hidden on the user's first message, with the trip instructions as an agent-only input (decision.trip.hidden_threads). Every write publishes the personal-changed realtime signal, including writes made by agents through the CLI. Gateway calls time out after 20 s and a failure is held for 60 s; the Calendar page and a trip's calendar events wait at most 6 s, a trip card itself never waits for the calendar, and a later answer fills the cache and publishes personal-changed.</context>
  <requirements refs="req.personal.section spec.cal.gateway_scope spec.trip.cli spec.trip.chat_hidden decision.cal.service_thread decision.trip.hidden_threads"/>
  <map>
    <entry name="rpcContract" kind="const">RPC contract shared with the UI.</entry>
    <entry name="TripSummary" kind="class">Trip row of the Trips list.</entry>
    <entry name="default" kind="func">Plugin factory.</entry>
  </map>
  <changes last="0.3.0 trip_events split from trip_get; trip_complete marks a trip as having taken place"/>
</module>
*/
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { CalendarGateway, type GatewayPort } from "./lib/calendar-gateway.ts";
import { eventsByTripDay, normalizeEvents, selectCalendars, tripBands, type CalEvent } from "./lib/calendar-events.ts";
import { summarizeBudget } from "./lib/trip-budget.ts";
import { ensureTripChat, type ThreadsPort } from "./lib/trip-chat.ts";
import { runTripCommand, TRIP_USAGE } from "./lib/trip-commands.ts";
import { ISO_DATE, type Trip } from "./lib/trip-model.ts";
import { TripStore } from "./lib/trip-store.ts";
import { buildRoute, buildTimeline } from "./lib/trip-timeline.ts";

const run = promisify(execFile);
const GATEWAY = "bb--mcp-gateway";
import { roadMapSchema, decodeLine, type RoadMap } from "./lib/road-map.ts";

type SavedMap = { stops: string; map: RoadMap };
const CHANGED = "personal-changed";
const CALL_TIMEOUT_MS = 20_000;
const PAGE_BUDGET_MS = 6_000;
const FAILURE_HOLD_MS = 60_000;
const isoDate = z.string().regex(ISO_DATE);
const json = z.any();

export const rpcContract = defineRpcContract({
  trips_list: { input: z.null(), output: z.object({ trips: z.array(json) }) },
  trip_road_set: { input: z.object({ id: z.string(), map: roadMapSchema }), output: z.boolean() },
  trip_get: { input: z.object({ id: z.string() }), output: json },
  trip_events: { input: z.object({ id: z.string() }), output: z.object({ events: json, calendarError: z.string().nullable() }) },
  trip_complete: { input: z.object({ id: z.string(), done: z.boolean() }), output: z.object({ ok: z.boolean() }) },
  trip_section_toggle: { input: z.object({ id: z.string(), section: z.string().min(1).max(60), index: z.number().int().nonnegative() }), output: z.object({ ok: z.boolean(), checked: z.boolean() }) },
  trip_create: {
    input: z.object({ title: z.string().trim().min(1).max(120), startDate: isoDate, endDate: isoDate, currency: z.string().regex(/^[A-Z]{3}$/).optional() }),
    output: z.object({ ok: z.boolean(), id: z.string().nullable(), errors: z.array(z.string()) }),
  },
  trip_delete: { input: z.object({ id: z.string() }), output: z.object({ removed: z.boolean() }) },
  trip_chat_thread: { input: z.object({ id: z.string() }), output: z.object({ threadId: z.string().nullable(), providerId: z.string().nullable(), defaults: z.object({ projectId: z.string(), providerId: z.string(), model: z.string() }) }) },
  trip_chat_start: { 
    input: z.object({
      id: z.string(),
      text: z.string().trim().min(1).max(8000),
      /** What the user picked; the configured default when absent. */
      choice: z.object({ providerId: z.string().min(1).max(200), model: z.string().min(1).max(300), reasoningLevel: z.string().min(1).max(50).optional() }).optional(),
      /** The chat the user switched away from; it is archived once the new one exists. */
      replaceThreadId: z.string().nullable().optional(),
    }),
    output: z.object({ threadId: z.string(), providerId: z.string().nullable() }),
  },
  calendar_window: { input: z.object({ from: isoDate, to: isoDate }), output: json },
  calendar_select: { input: z.object({ ids: z.array(z.string()).nullable() }), output: z.object({ ok: z.boolean() }) },
});

export type TripSummary = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  currency: string;
  budgetMinor: number | null;
  spentMinor: number;
  places: string[];
  hasChat: boolean;
  /** The user marked the trip as having taken place. */
  done: boolean;
};

function bbBinary(): string {
  const candidates = [
    process.env.BB_CLI,
    "/Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/host-daemon/dist/bb",
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
  return candidates.find((path) => existsSync(path)) ?? "bb";
}

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    roadMap: { type: "boolean", label: "Карта поездки по дорогам", default: false },
    projectId: { type: "string", label: "Project for trip chats", description: "Trip chats and the calendar service thread live in this project, hidden.", default: "proj_personal" },
    providerId: { type: "string", label: "Default provider for trip chats", default: "acp-opencode" },
    model: { type: "string", label: "Default model for trip chats", default: "opencode-go/deepseek-v4.1-flash" },
    timeZone: { type: "string", label: "Time zone", default: "Europe/Warsaw" },
  });
  const store = new TripStore(bb.storage.kv);
  const changed = () => bb.realtime.publish(CHANGED, { at: Date.now() });

  // --- Threads ---------------------------------------------------------------
  async function threadExists(threadId: string): Promise<boolean> {
    try {
      const thread = await bb.sdk.threads.get({ threadId });
      return !(thread as { deletedAt?: number | null }).deletedAt;
    } catch {
      return false;
    }
  }

  async function threadProvider(threadId: string): Promise<string | null> {
    try {
      return ((await bb.sdk.threads.get({ threadId })) as { providerId?: string }).providerId ?? null;
    } catch {
      return null;
    }
  }

  async function retireThread(threadId: string): Promise<void> {
    try {
      await bb.sdk.threads.stop({ threadId });
    } catch {
      // Nothing was running.
    }
    try {
      await bb.sdk.threads.archive({ threadId });
    } catch (error) {
      bb.log.warn(`could not archive trip chat: ${String(error)}`);
    }
  }

  function personalEnvironment() {
    return { type: "host" as const, workspace: { type: "personal" as const } };
  }

  async function reportThread(threadId: string): Promise<{ id: string; visibility: string; providerId: string; model: string | null }> {
    const thread = (await bb.sdk.threads.get({ threadId })) as { visibility: string; providerId: string };
    let model: string | null = null;
    try {
      model = (await bb.sdk.threads.defaultExecutionOptions({ threadId }))?.model ?? null;
    } catch {
      model = null;
    }
    return { id: threadId, visibility: thread.visibility, providerId: thread.providerId, model };
  }

  function threadsPort(firstMessage: string): ThreadsPort {
    return {
      async create(input) {
        const spawned = await bb.sdk.threads.spawn({
          projectId: input.projectId,
          providerId: input.providerId,
          model: input.model,
          ...(input.reasoningLevel ? { reasoningLevel: input.reasoningLevel } : {}),
          title: input.title,
          visibility: input.visibility,
          environment: personalEnvironment(),
          input: [
            { type: "text", text: input.instructions, visibility: "agent-only" },
            { type: "text", text: firstMessage },
          ],
          pluginMetadata: { kind: "trip-chat" },
        } as unknown as Parameters<typeof bb.sdk.threads.spawn>[0]);
        return reportThread((spawned as { id: string }).id);
      },
      exists: threadExists,
      retire: retireThread,
    };
  }

  // --- Calendar through the MCP gateway -------------------------------------
  const gatewayPort: GatewayPort = {
    async connectionDefault(connection) {
      const { connections } = await bb.sdk.plugins.callRpc({
        pluginId: GATEWAY,
        method: "connections.list",
        input: null,
        outputSchema: z.object({ connections: z.array(z.object({ slug: z.string(), enabled: z.boolean() }).passthrough()) }).passthrough(),
      });
      return connections.find((entry) => entry.slug === connection)?.enabled ?? false;
    },
    async setThreadAccess(threadId, connection) {
      await bb.sdk.plugins.callRpc({
        pluginId: GATEWAY,
        method: "access.setThread",
        input: { threadId, connection, override: "on" },
        outputSchema: z.unknown(),
      });
    },
    async callTool(threadId, connection, tool, args) {
      let stdout: string;
      try {
        ({ stdout } = await run(bbBinary(), ["mcp-gateway", "call", `${connection}__${tool}`, "--args", JSON.stringify(args), "--json"], {
          env: { ...process.env, BB_THREAD_ID: threadId },
          timeout: CALL_TIMEOUT_MS,
          maxBuffer: 16 * 1024 * 1024,
        }));
      } catch (error) {
        const killed = (error as { killed?: boolean }).killed === true;
        throw new Error(killed
          ? `Google Calendar не ответил за ${CALL_TIMEOUT_MS / 1000} с. Возможно, истёк вход: выполни \`bb mcp-gateway sign-in ${connection}\` или войди заново в Settings → MCP connections.`
          : `Google Calendar вернул ошибку: ${(error as { stderr?: string }).stderr?.trim() || String(error)}`);
      }
      const parsed = JSON.parse(stdout) as { isError?: boolean; structuredContent?: unknown; content?: { text?: string }[] };
      if (parsed.isError) throw new Error(parsed.content?.[0]?.text ?? `${tool} failed`);
      return parsed.structuredContent ?? null;
    },
  };

  let serviceThreadPromise: Promise<string> | null = null;
  async function serviceThread(): Promise<string> {
    const saved = await bb.storage.kv.get<string>("cal:serviceThread");
    if (saved && (await threadExists(saved))) return saved;
    const { projectId, providerId, model } = await settings.get();
    const spawned = await bb.sdk.threads.spawn({
      projectId,
      providerId,
      model,
      title: "Personal · calendar access",
      visibility: "hidden",
      environment: personalEnvironment(),
      // Scheduled far ahead on purpose: the thread only carries gcal access and never runs a turn.
      sendAt: Date.UTC(2099, 0, 1),
      prompt: "Service thread of the Personal plugin: it only carries Google Calendar read access. No action is needed.",
      pluginMetadata: { kind: "calendar-service" },
    } as unknown as Parameters<typeof bb.sdk.threads.spawn>[0]);
    const id = (spawned as { id: string }).id;
    await bb.storage.kv.set("cal:serviceThread", id);
    return id;
  }
  const calendar = new CalendarGateway(gatewayPort, () => {
    serviceThreadPromise ??= serviceThread().finally(() => { serviceThreadPromise = null; });
    return serviceThreadPromise;
  });

  const cache = new Map<string, { at: number; value: unknown }>();
  const inflight = new Map<string, Promise<unknown>>();
  let lastFailure: { at: number; message: string } | null = null;
  async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.value as T;
    // A recent failure is reported at once instead of waiting for the timeout again.
    if (lastFailure && Date.now() - lastFailure.at < FAILURE_HOLD_MS) throw new Error(lastFailure.message);
    const running = inflight.get(key);
    if (running) return running as Promise<T>;
    const pending = load().then(
      (value) => { cache.set(key, { at: Date.now(), value }); lastFailure = null; return value; },
      (error: unknown) => { lastFailure = { at: Date.now(), message: error instanceof Error ? error.message : String(error) }; throw error; },
    ).finally(() => inflight.delete(key));
    inflight.set(key, pending);
    return pending;
  }

  // The page never waits for the calendar longer than this; a slower answer lands in the cache and a realtime ping refreshes the page.
  async function withinBudget<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        work.then(() => changed(), () => undefined);
        reject(new Error("Google Calendar ещё загружается, страница обновится сама."));
      }, PAGE_BUDGET_MS);
    });
    try {
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Whether Google ended the sign-in. Known at once, while a call would only hang until its timeout. */
  async function calendarSignInEnded(): Promise<boolean> {
    try {
      const { connections } = await bb.sdk.plugins.callRpc({
        pluginId: GATEWAY,
        method: "connections.list",
        input: null,
        outputSchema: z.object({ connections: z.array(z.object({ slug: z.string(), needsSignIn: z.boolean().optional() }).passthrough()) }).passthrough(),
      });
      return connections.find((entry) => entry.slug === "gcal")?.needsSignIn === true;
    } catch {
      return false; // The call itself will report what is wrong.
    }
  }

  async function calendarEvents(from: string, to: string): Promise<{ calendars: { id: string; summary: string; selected: boolean }[]; events: CalEvent[] }> {
    if (await calendarSignInEnded()) throw new Error("вход в Google Calendar истёк. Войди заново: Settings → MCP connections → Google Calendar.");
    const { timeZone } = await settings.get();
    const listed = await cached("calendars", () => calendar.listCalendars());
    const saved = (await bb.storage.kv.get<string[] | null>("cal:selected")) ?? null;
    const selected = selectCalendars(listed, saved);
    const end = new Date(`${to}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    const endLocal = `${end.toISOString().slice(0, 10)}T00:00:00`;
    const batches = await Promise.all(selected.map(async (calendarId) => ({
      calendarId,
      events: await cached(`events:${calendarId}:${from}:${to}`, () => calendar.listEvents(calendarId, `${from}T00:00:00`, endLocal)),
    })));
    return {
      calendars: listed.map((entry) => ({ id: entry.id, summary: entry.summary, selected: selected.includes(entry.id) })),
      events: normalizeEvents(batches, timeZone),
    };
  }

  function summary(trip: Trip): TripSummary {
    return {
      id: trip.id,
      title: trip.title,
      startDate: trip.startDate,
      endDate: trip.endDate,
      currency: trip.currency,
      budgetMinor: trip.budgetMinor,
      spentMinor: summarizeBudget(trip).spentMinor,
      places: trip.places.filter((place) => place.kind === "stay").map((place) => place.name),
      hasChat: trip.chatThreadId !== null,
      done: !!trip.completedAt,
    };
  }

  bb.rpc.register(rpcContract, {
    async trips_list() {
      return { trips: (await store.list()).map(summary) };
    },
    async trip_road_set({ id, map }) {
      const trip = await store.get(id);
      if (!trip) throw new Error("Unknown trip");
      for (const line of [map.route, ...map.roads, ...map.rivers]) decodeLine(line);
      await bb.storage.kv.set("road:" + id, { stops: JSON.stringify(buildRoute(trip)), map });
      changed();
      return true;
    },
    async trip_get({ id }) {
      const trip = await store.get(id);
      if (!trip) throw new Error("This trip no longer exists.");
      const route = buildRoute(trip);
      const saved = (await settings.get()).roadMap ? await bb.storage.kv.get<SavedMap>("road:" + id) : null;
      const road = saved?.stops === JSON.stringify(route) ? saved.map : null;
      return { trip, timeline: buildTimeline(trip), route, road, budget: summarizeBudget(trip) };
    },
    // Separate from trip_get so the card never waits for Google Calendar.
    async trip_events({ id }) {
      const trip = await store.get(id);
      if (!trip) throw new Error("This trip no longer exists.");
      try {
        const window = await withinBudget(calendarEvents(trip.startDate, trip.endDate));
        return { events: eventsByTripDay(window.events, trip), calendarError: null };
      } catch (error) {
        return { events: null, calendarError: error instanceof Error ? error.message : String(error) };
      }
    },
    async trip_complete({ id, done }) {
      const written = await store.update(id, (draft) => { draft.completedAt = done ? new Date().toISOString() : null; }, done ? "complete" : "reopen");
      if (!written.ok) throw new Error(`Not saved: ${written.errors.join("; ")}`);
      changed();
      return { ok: true };
    },
    async trip_section_toggle({ id, section, index }) {
      const trip = await store.get(id);
      if (!trip) throw new Error("This trip no longer exists.");
      const content = trip.sections[section];
      if (content === undefined) throw new Error("No such section");
      const task = /^(\s*[-*]\s+\[)([ xX])(\]\s+.*)$/;
      let seen = -1;
      let found = false;
      let checked = false;
      const next = content.split("\n").map((line) => {
        const match = task.exec(line);
        if (!match) return line;
        seen += 1;
        if (seen !== index) return line;
        found = true;
        checked = match[2] === " ";
        return `${match[1]}${checked ? "x" : " "}${match[3]}`;
      }).join("\n");
      if (!found) throw new Error("No such checklist item");
      const written = await store.update(id, (draft) => { draft.sections[section] = next; }, "section toggle");
      if (!written.ok) throw new Error(`Not saved: ${written.errors.join("; ")}`);
      changed();
      return { ok: true, checked };
    },
    async trip_create(input) {
      const result = await store.create(input);
      if (result.ok) changed();
      return result.ok ? { ok: true, id: result.trip.id, errors: [] } : { ok: false, id: null, errors: result.errors };
    },
    async trip_delete({ id }) {
      const trip = await store.get(id);
      const removed = await store.remove(id);
      if (trip?.chatThreadId && (await threadExists(trip.chatThreadId))) {
        await retireThread(trip.chatThreadId);
      }
      if (removed) { await bb.storage.kv.delete("road:" + id); changed(); }
      return { removed };
    },
    async trip_chat_thread({ id }) {
      const trip = await store.get(id);
      const threadId = trip?.chatThreadId ?? null;
      const { projectId, providerId, model } = await settings.get();
      const defaults = { projectId, providerId, model };
      if (!threadId || !(await threadExists(threadId))) return { threadId: null, providerId: null, defaults };
      return { threadId, providerId: await threadProvider(threadId), defaults };
    },
    async trip_chat_start({ id, text, choice, replaceThreadId }) {
      const { projectId, providerId, model } = await settings.get();
      const result = await ensureTripChat(store, id, threadsPort(text), { projectId, ...(choice ?? { providerId, model }) }, replaceThreadId ?? null);
      if (!result.created) await bb.sdk.threads.send({ threadId: result.threadId, input: [{ type: "text", text }] } as unknown as Parameters<typeof bb.sdk.threads.send>[0]);
      changed();
      return { threadId: result.threadId, providerId: await threadProvider(result.threadId) };
    },
    async calendar_window({ from, to }) {
      const trips = (await store.list()).filter((trip) => trip.endDate >= from && trip.startDate <= to);
      const bands = tripBands(trips.map((trip) => ({ id: trip.id, title: trip.title, startDate: trip.startDate, endDate: trip.endDate })));
      try {
        const window = await withinBudget(calendarEvents(from, to));
        return { ...window, bands, error: null };
      } catch (error) {
        return { calendars: [], events: [], bands, error: error instanceof Error ? error.message : String(error) };
      }
    },
    async calendar_select({ ids }) {
      await bb.storage.kv.set("cal:selected", ids);
      cache.clear();
      changed();
      return { ok: true };
    },
  });

  bb.cli.register({
    name: "personal",
    summary: "Personal section: record changes to the trip of this chat",
    commands: [
      { name: "trip", summary: "Show or change the trip bound to this chat (trip chats only)", usage: "bb personal trip <show|title|dates|origin|place|day|budget|expense|section> [args]" },
    ],
    async run(argv, ctx) {
      const [group, ...rest] = argv;
      if (group !== "trip") return { exitCode: group === undefined || group === "help" || group === "--help" ? 0 : 1, stdout: TRIP_USAGE };
      const result = await runTripCommand(rest, ctx.threadId, store);
      if (result.exitCode === 0 && rest.length > 0 && rest[0] !== "show" && rest[0] !== "help") changed();
      return result;
    },
  });
}
