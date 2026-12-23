/** Tests for spec.trip.chat_single_thread, spec.trip.chat_hidden, spec.trip.chat_default_model (inv.travel.trip_chat.*). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSeq, printRecords, records } from "../lib/grace-log.ts";
import { ensureTripChat, type ThreadsPort } from "../lib/trip-chat.ts";
import { runTripCommand } from "../lib/trip-commands.ts";
import { tatryStore } from "./trip-fixtures.ts";

function fakeThreads() {
  const created: Parameters<ThreadsPort["create"]>[0][] = [];
  const alive = new Set<string>();
  const retired: string[] = [];
  const port: ThreadsPort = {
    async create(input) {
      created.push(input);
      const id = `thr_fake${created.length}`;
      alive.add(id);
      return { id, visibility: input.visibility, providerId: input.providerId, model: input.model };
    },
    async exists(threadId) {
      return alive.has(threadId);
    },
    async retire(threadId) {
      retired.push(threadId);
    },
  };
  return { port, created, alive, retired };
}

const CONFIG = { projectId: "proj_test", providerId: "acp-opencode", model: "opencode-go/deepseek-v4.1-flash" };

test("a trip gets one hidden chat on the default model, reused on reopen", async () => {
  const { store, tatryId } = await tatryStore();
  const threads = fakeThreads();
  const start = lastSeq();
  const first = await ensureTripChat(store, tatryId, threads.port, CONFIG);
  const second = await ensureTripChat(store, tatryId, threads.port, CONFIG);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(first.threadId, second.threadId);
  assert.equal(threads.created.length, 1);
  assert.equal(threads.created[0]!.visibility, "hidden");
  assert.match(threads.created[0]!.instructions, /bb personal trip/);

  for (const invariant of ["inv.travel.trip_chat.single", "inv.travel.trip_chat.hidden", "inv.travel.trip_chat.model"]) {
    const evidence = records(start, { invariant });
    printRecords(evidence, invariant);
    assert.ok(evidence.length >= 1, `${invariant} has evidence`);
    assert.ok(evidence.every((record) => record.signal === "ok"));
  }
  assert.equal(records(start, { invariant: "inv.travel.trip_chat.single" }).length, 2);

  const viaChat = await runTripCommand(["expense", "add", "60", "Coffee"], first.threadId, store);
  assert.equal(viaChat.exitCode, 0, "the new chat thread can change its own trip");
});

test("a deleted chat thread is replaced and the old binding dropped", async () => {
  const { store, tatryId } = await tatryStore();
  const threads = fakeThreads();
  const first = await ensureTripChat(store, tatryId, threads.port, CONFIG);
  threads.alive.delete(first.threadId);
  const start = lastSeq();
  const second = await ensureTripChat(store, tatryId, threads.port, CONFIG);
  assert.notEqual(second.threadId, first.threadId);
  assert.equal((await runTripCommand(["show"], first.threadId, store)).exitCode, 1);
  const evidence = records(start, { invariant: "inv.travel.trip_chat.single" });
  printRecords(evidence, "REPLACED CHAT EVIDENCE");
  assert.equal(evidence.at(-1)!.value, 1);
});

test("switching to another provider replaces the chat once and moves the binding", async () => {
  const { store, tatryId } = await tatryStore();
  const threads = fakeThreads();
  const first = await ensureTripChat(store, tatryId, threads.port, CONFIG);
  const picked = { projectId: "proj_test", providerId: "codex", model: "some-model", reasoningLevel: "low" };
  const start = lastSeq();
  const second = await ensureTripChat(store, tatryId, threads.port, picked, first.threadId);
  assert.equal(second.created, true);
  assert.notEqual(second.threadId, first.threadId);
  assert.deepEqual(threads.retired, [first.threadId]);
  const created = threads.created[1]!;
  assert.deepEqual([created.providerId, created.model, created.reasoningLevel, created.visibility], ["codex", "some-model", "low", "hidden"]);
  assert.ok(created.instructions.includes(first.threadId), "the new agent knows where the earlier chat is");
  assert.equal((await runTripCommand(["show"], first.threadId, store)).exitCode, 1, "the old chat can no longer change the trip");
  assert.equal((await runTripCommand(["show"], second.threadId, store)).exitCode, 0);

  // A second window that still shows the old chat must not replace the new one.
  const late = await ensureTripChat(store, tatryId, threads.port, picked, first.threadId);
  assert.deepEqual(late, { threadId: second.threadId, created: false });
  assert.equal(threads.created.length, 2);
  const evidence = records(start, { invariant: "inv.travel.trip_chat.single" });
  assert.ok(evidence.every((record) => record.value === 1));
});
