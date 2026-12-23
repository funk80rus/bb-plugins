import assert from "node:assert/strict";
import { test } from "node:test";
import { isBlocked, rejection, type Dispatch } from "../lib/policy.ts";

const LISTED = { providerId: "codex", model: "gpt-small", name: "Small" };
const start = (over: Partial<Dispatch> = {}): Dispatch => ({
  thread: { id: "thr_1", status: "pending" },
  initiator: "user",
  origin: "cli",
  originPluginId: null,
  parentThreadId: "thr_parent",
  senderThreadId: null,
  requestedExecution: { providerId: "codex", model: "gpt-big" },
  executionSources: { model: "explicit" },
  ...over,
});
const followUp = (over: Partial<Dispatch> = {}) =>
  start({
    thread: { id: "thr_1", status: "idle" },
    initiator: "agent",
    origin: null,
    senderThreadId: "thr_parent",
    ...over,
  });
const blocked = (ctx: Dispatch, last: string | null = null, list = [LISTED]) =>
  isBlocked(ctx, list, async () => last);

test("an empty list limits nothing", async () => {
  assert.equal(await blocked(start(), null, []), false);
});

test("an agent's start needs a listed model", async () => {
  assert.equal(await blocked(start()), true);
  assert.equal(await blocked(start({ requestedExecution: LISTED })), false);
  assert.equal(await blocked(start({ parentThreadId: null })), true);
  assert.equal(await blocked(start({ origin: "sdk" })), true);
});

test("the same model at another provider is another entry", async () => {
  const requestedExecution = { providerId: "other", model: "gpt-small" };
  assert.equal(await blocked(start({ requestedExecution })), true);
});

test("a start without a model is not on the list", async () => {
  const requestedExecution = { providerId: "codex", model: null };
  assert.equal(await blocked(start({ requestedExecution })), true);
});

test("threads the user starts in the app are free, children included", async () => {
  assert.equal(await blocked(start({ origin: "app" })), false);
  assert.equal(await blocked(start({ origin: "app", parentThreadId: null })), false);
});

test("a plugin is limited only when it adds a child thread", async () => {
  const origin = "plugin";
  assert.equal(await blocked(start({ origin, parentThreadId: null })), false);
  assert.equal(await blocked(start({ origin })), true);
});

test("a running subagent keeps its model and cannot be moved off the list", async () => {
  assert.equal(await blocked(followUp(), "gpt-big"), false);
  assert.equal(await blocked(followUp(), "gpt-small"), true);
  assert.equal(await blocked(followUp({ thread: { id: "t", status: "active" } }), "gpt-small"), true);
  assert.equal(await blocked(followUp(), null), false);
});

test("the user and bb itself are never limited in a running thread", async () => {
  assert.equal(await blocked(followUp({ initiator: "user", senderThreadId: null }), "gpt-small"), false);
  assert.equal(await blocked(followUp({ initiator: "system", senderThreadId: null }), "gpt-small"), false);
});

test("a model the user picked in their own thread does not block an agent's message", async () => {
  const own = { parentThreadId: null, executionSources: { model: null } };
  assert.equal(await blocked(followUp(own), "gpt-small"), false);
  assert.equal(await blocked(followUp({ parentThreadId: null }), "gpt-small"), true);
});

test("the rejection names the model and the allowed ones", () => {
  const text = rejection({ providerId: "codex", model: "gpt-big" }, [LISTED]);
  assert.match(text, /codex\/gpt-big/);
  assert.match(text, /--provider codex --model gpt-small/);
});
