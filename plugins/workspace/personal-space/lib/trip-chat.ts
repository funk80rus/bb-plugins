/**
<module id="travel.trip_chat" domain="dom.travel" layer="layer.service" tech="tech.node_stdlib">
  <purpose>Give each trip exactly one hidden chat thread on the default model, bound to that trip, so the user talks to an agent that can change only this trip; replace it with a fresh chat when the user picks another provider.</purpose>
  <context>Threads are created hidden (decision.trip.hidden_threads) through a ThreadsPort so bb's Home and Chat lists skip them. The binding is stored before the thread id is returned, so the agent's first command already resolves the trip. Single-thread evidence counts the stored bindings of the trip after every ensure; visibility evidence uses what the port reports for the created thread; model evidence compares the provider and model the port reports for the created thread with the configured defaults.</context>
  <requirements refs="req.trip.chat spec.trip.chat_single_thread spec.trip.chat_hidden spec.trip.chat_default_model decision.trip.hidden_threads"/>
  <map>
    <entry name="ThreadsPort" kind="class">Port that creates a thread and reports its id and visibility.</entry>
    <entry name="ChatConfig" kind="class">Project, provider and model used for new trip chats.</entry>
    <entry name="tripChatInstructions" kind="func">Instructions for the trip agent.</entry>
    <entry name="ensureTripChat" kind="func">Return the trip's chat thread, creating and binding it once, or replacing the one the user switched away from.</entry>
  </map>
  <invariants>
    <invariant id="inv.travel.trip_chat.single" checks="spec.trip.chat_single_thread" accepts="eq" proof="exp.trip.chat_single_thread" logs="trip.chat.ensure"/>
    <invariant id="inv.travel.trip_chat.hidden" checks="spec.trip.chat_hidden" accepts="eq" proof="exp.trip.chat_hidden" logs="trip.chat.visibility"/>
    <invariant id="inv.travel.trip_chat.model" checks="spec.trip.chat_default_model" accepts="eq" proof="exp.trip.chat_default_model" logs="trip.chat.model"/>
  </invariants>
  <changes last="0.2.0 a chat can be replaced by one on another provider"/>
</module>
*/
import { moduleLogger } from "./grace-log.ts";
import type { Trip } from "./trip-model.ts";
import type { TripStore } from "./trip-store.ts";

const log = moduleLogger("travel.trip_chat", "dom.travel", "layer.service", "lib/trip-chat.ts");

export interface ThreadsPort {
  create(input: {
    projectId: string;
    title: string;
    providerId: string;
    model: string;
    visibility: "hidden";
    instructions: string;
    reasoningLevel?: string;
  }): Promise<{ id: string; visibility: string; providerId: string; model: string | null }>;
  exists(threadId: string): Promise<boolean>;
  /** Stop and archive a chat that another one replaced. */
  retire(threadId: string): Promise<void>;
}

export type ChatConfig = { projectId: string; providerId: string; model: string; reasoningLevel?: string };

/** What the trip agent must know; appended to its first turn. */
export function tripChatInstructions(trip: Trip, previousThreadId: string | null = null): string {
  return [
    `You are the assistant for one trip: "${trip.title}" (${trip.startDate} → ${trip.endDate}).`,
    "The user tells you in free form what is planned, what happened and what was spent. Record it in this trip's card with `bb personal trip …` commands (run `bb personal trip help` for the list, `bb personal trip show` to see the card).",
    "The commands always act on this trip only; never try to reach other trips.",
    "Keep the strict parts precise: dates as YYYY-MM-DD, amounts with the trip currency, one expense per purchase with a short note and a category (transport, stay, ski, food, fun, other).",
    "Put everything else (hotel details, ideas, booking numbers the user gives you, packing lists) into named sections with `section set` or `section append`.",
    "After recording, reply briefly with what you saved. Ask only when an amount or date is unclear.",
    ...(previousThreadId ? [`The user moved here from an earlier chat about this trip. What was recorded there is in the card. Only if the user refers to that conversation, read it with \`bb thread log ${previousThreadId}\`.`] : []),
  ].join("\n");
}

/** The trip's single chat thread; created hidden on first use. When it is still `replaceThreadId`, a new one takes its place. */
export async function ensureTripChat(store: TripStore, tripId: string, threads: ThreadsPort, config: ChatConfig, replaceThreadId: string | null = null): Promise<{ threadId: string; created: boolean }> {
  const trip = await store.get(tripId);
  if (!trip) throw new Error(`No trip ${tripId}`);
  const stored = trip.chatThreadId;
  let created = false;
  const previous = stored && (await threads.exists(stored)) ? stored : null;
  let threadId = previous;
  if (!threadId || threadId === replaceThreadId) {
    const requested = { providerId: config.providerId, model: config.model };
    const thread = await threads.create({
      projectId: config.projectId,
      title: `Trip · ${trip.title}`,
      providerId: requested.providerId,
      model: requested.model,
      visibility: "hidden",
      instructions: tripChatInstructions(trip, previous),
      ...(config.reasoningLevel ? { reasoningLevel: config.reasoningLevel } : {}),
    });
    log.check("trip.chat.visibility", {
      claim: "spec.trip.chat_hidden",
      invariant: "inv.travel.trip_chat.hidden",
      expectation: "exp.trip.chat_hidden",
      value: thread.visibility,
      expected: "hidden",
      at: "ensureTripChat",
      msg: "The trip chat thread was created hidden.",
      attrs: { trip: tripId },
    });
    log.check("trip.chat.model", {
      claim: "spec.trip.chat_default_model",
      invariant: "inv.travel.trip_chat.model",
      expectation: "exp.trip.chat_default_model",
      value: { providerId: thread.providerId, model: thread.model },
      expected: { providerId: config.providerId, model: config.model },
      at: "ensureTripChat",
      msg: "The trip chat starts on the requested provider and model (the configured default unless the user picked another).",
      attrs: { trip: tripId },
    });
    for (const stale of await store.threadsFor(tripId)) {
      if (stale !== thread.id) await store.unbind(stale);
    }
    await store.bind(thread.id, tripId);
    const saved = await store.update(tripId, (draft) => { draft.chatThreadId = thread.id; }, "chat bind");
    if (!saved.ok) throw new Error(saved.errors.join("; "));
    threadId = thread.id;
    created = true;
    if (previous) await threads.retire(previous);
  }
  const bound = await store.threadsFor(tripId);
  log.check("trip.chat.ensure", {
    claim: "spec.trip.chat_single_thread",
    invariant: "inv.travel.trip_chat.single",
    expectation: "exp.trip.chat_single_thread",
    value: bound.length,
    expected: 1,
    at: "ensureTripChat",
    msg: "The trip has exactly one bound chat thread.",
    attrs: { trip: tripId, created, bound_is_returned: bound[0] === threadId },
  });
  return { threadId, created };
}
