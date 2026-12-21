// Test runner for the personal-space evidence suite (develop v4.0 adaptation, decision.personal.ts_evidence).
// Opens a grace.run.start marker, runs the given test files (default: every tests/*.test.ts except the
// regression gate) with `node --test`, then runs tests/regression-gate.test.ts last.
// Usage: GRACE_LOG_PATH=<abs log> node scripts/test.mjs [tests/foo.test.ts ...]
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.GRACE_LOG_PATH) {
  console.error("Set GRACE_LOG_PATH to the slice or integrated log path.");
  process.exit(2);
}
process.env.GRACE_PROOF = "test";
const { startRun } = await import(join(root, "lib", "grace-log.ts"));
startRun({ runner: "scripts/test.mjs" });

const gate = join("tests", "regression-gate.test.ts");
const requested = process.argv.slice(2);
const files = requested.length > 0
  ? requested.filter((file) => !file.endsWith("regression-gate.test.ts"))
  : readdirSync(join(root, "tests"))
      .filter((name) => name.endsWith(".test.ts") && name !== "regression-gate.test.ts")
      .sort()
      .map((name) => join("tests", name));

const run = (args) => spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...args], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
const suite = files.length > 0 ? run(files) : { status: 0 };
const gateRun = run([gate]);
process.exit(suite.status === 0 && gateRun.status === 0 ? 0 : 1);
