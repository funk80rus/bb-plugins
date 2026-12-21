/** Regression gate (TS port of the develop template): fails unless the host checker proves the evidence chain. The only test that spawns a subprocess. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const DEFAULT_HOST = join(homedir(), ".agents", "skills", "develop");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("regression gate passes over the last evidence run", () => {
  const host = process.env.GRACE_HOST ?? DEFAULT_HOST;
  const checker = join(host, "tools", "grace", "check.py");
  assert.ok(existsSync(checker), `GRACE checker not found at ${checker}; the gate must not be skipped.`);
  const args = ["-B", checker, "--target", root, "--mode", "gate", "--run", process.env.GRACE_GATE_RUN ?? "last", "--slices"];
  if (process.env.GRACE_LOG_PATH) args.push("--log", process.env.GRACE_LOG_PATH);
  if (process.env.GRACE_GATE_PATHS) args.push("--paths", ...process.env.GRACE_GATE_PATHS.split(" "));
  const completed = spawnSync("python3", args, { encoding: "utf8", timeout: 600_000 });
  console.log(completed.stdout);
  if (completed.stderr) console.error(completed.stderr);
  assert.equal(completed.status, 0, "GRACE regression gate failed: read the FAIL lines and slices above.");
});
