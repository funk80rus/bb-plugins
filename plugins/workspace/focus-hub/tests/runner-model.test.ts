import assert from "node:assert/strict";
import { test } from "node:test";
import {
  nextRun,
  plainOutput,
  runConfigSchema,
  subprojectPathSchema,
  type RunRecord,
} from "../lib/runner-model.ts";

const run: RunRecord = { terminalId: "t", hostId: "h", startedAt: 1, status: "running", problem: null };
const exited = (exitCode: number | null, closeReason = "process-exit") =>
  ({ status: "exited", exitCode, closeReason }) as const;

test("a run follows its terminal", () => {
  assert.equal(nextRun(run, { status: "running", exitCode: null, closeReason: null }, false).status, "running");
  assert.equal(nextRun(run, { status: "disconnected", exitCode: null, closeReason: null }, false).status, "running");
  assert.equal(nextRun(run, exited(0), false).status, "stopped");
  assert.equal(nextRun(run, exited(0), true).status, "background");
  assert.equal(nextRun(run, exited(0, "user"), true).status, "stopped");
  assert.match(nextRun(run, exited(3), true).problem ?? "", /code 3/);
  assert.equal(nextRun(run, exited(null, "daemon-disconnect"), false).status, "failed");
  assert.equal(nextRun(run, null, false).status, "failed");
});

test("the folder stays inside the project", () => {
  const folder = (value: string) => runConfigSchema.safeParse({ command: "x", stopCommand: null, folder: value }).success;
  assert.ok(folder("web/app"));
  for (const bad of ["/etc", "../other", "web/../../x", "~/x", "C:\\x"]) assert.ok(!folder(bad), bad);
});

test("the subproject stays inside the project", () => {
  assert.ok(subprojectPathSchema.safeParse("tools/Tomba2Edit").success);
  for (const bad of ["/etc", "../other", "tools/../../x", "~/x", "C:\\x"]) {
    assert.ok(!subprojectPathSchema.safeParse(bad).success, bad);
  }
});

test("terminal output becomes plain text", () => {
  assert.equal(plainOutput("\x1b[32mready\x1b[0m\r\n10%\r50%\rdone\r\n\x1b]0;title\x07end\r\n"), "ready\ndone\nend");
  assert.equal(plainOutput("\x1bMabc \x1b(Bdef"), "abc def");
});
