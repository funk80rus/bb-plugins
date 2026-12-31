import assert from "node:assert/strict";
import { test } from "node:test";
import { inactiveSessions, type SweepThread } from "../lib/auto-archive.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

function thread(
  id: string,
  daysAgo: number,
  over: Record<string, unknown> = {},
): SweepThread {
  return {
    id,
    parentThreadId: null,
    originPluginId: "my-chat",
    archivedAt: null,
    deletedAt: null,
    pinnedAt: null,
    hasPendingInteraction: false,
    queuedWork: "none",
    status: "idle",
    updatedAt: NOW - daysAgo * DAY,
    latestAttentionAt: null,
    createdAt: 0,
    runtime: { displayStatus: "idle" },
    activity: {
      activeBackgroundAgentCount: 0,
      activeBackgroundCommandCount: 0,
      activePlanModeCount: 0,
      activeWorkflowCount: 0,
    },
    ...over,
  } as SweepThread;
}
const ids = (threads: SweepThread[]) =>
  inactiveSessions(threads, NOW, 3).map(({ id }) => id);

test("only Chat's own old sessions are picked", () => {
  assert.deepEqual(
    ids([
      thread("old", 4),
      thread("fresh", 2),
      thread("work", 9, { originPluginId: null }),
      thread("done", 9, { archivedAt: 1 }),
    ]),
    ["old"],
  );
});

test("pinned, asking and working sessions stay", () => {
  assert.deepEqual(
    ids([
      thread("pinned", 9, { pinnedAt: 1 }),
      thread("asking", 9, { hasPendingInteraction: true }),
      thread("working", 9, { status: "active" }),
    ]),
    [],
  );
});

test("a session is as fresh as anything under it", () => {
  const kid = (daysAgo: number, over = {}) =>
    thread("kid", daysAgo, {
      parentThreadId: "old",
      originPluginId: null,
      ...over,
    });
  assert.deepEqual(ids([thread("old", 9), kid(1)]), []);
  assert.deepEqual(ids([thread("old", 9), kid(9, { pinnedAt: 1 })]), []);
  assert.deepEqual(inactiveSessions([thread("old", 9), kid(9)], NOW, 3), [
    { id: "old", hasChildren: true },
  ]);
});
