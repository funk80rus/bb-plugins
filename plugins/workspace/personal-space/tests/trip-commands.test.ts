/** Tests for spec.trip.isolation (inv.travel.trip_commands.isolation) and spec.trip.cli (inv.travel.trip_commands.bounded). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSeq, printRecords, records } from "../lib/grace-log.ts";
import { OUTPUT_LIMIT, runTripCommand } from "../lib/trip-commands.ts";
import { tatryStore } from "./trip-fixtures.ts";

test("commands change only the trip bound to the calling thread", async () => {
  const { store, tatryId, otherId } = await tatryStore();
  const otherBefore = JSON.stringify(await store.get(otherId));
  const start = lastSeq();
  const fromTatry = await runTripCommand(["expense", "add", "120", "Ski passes", "--category", "ski"], "thr_tatry", store);
  const fromOther = await runTripCommand(["day", "add", "2027-02-07", "Old town walk"], "thr_other", store);
  const fromStranger = await runTripCommand(["expense", "add", "999", "Should not land"], "thr_random", store);
  const noThread = await runTripCommand(["show"], undefined, store);
  assert.equal(fromTatry.exitCode, 0);
  assert.equal(fromOther.exitCode, 0);
  assert.equal(fromStranger.exitCode, 1);
  assert.equal(noThread.exitCode, 1);

  const tatry = (await store.get(tatryId))!;
  const other = (await store.get(otherId))!;
  assert.equal(tatry.expenses.length, 1);
  assert.equal(other.expenses.length, 0);
  assert.deepEqual(other.days["2027-02-07"], ["Old town walk"]);
  assert.notEqual(JSON.stringify(other), otherBefore);
  assert.ok(!JSON.stringify([tatry, other]).includes("Should not land"));

  const evidence = records(start, { invariant: "inv.travel.trip_commands.isolation" });
  printRecords(evidence, "ISOLATION EVIDENCE");
  assert.equal(evidence.length, 4);
  assert.ok(evidence.every((record) => record.signal === "ok" && record.value === 0));
  assert.equal(evidence.filter((record) => (record.attrs as { refused?: boolean }).refused).length, 2);
});

test("every subcommand applies one change with bounded output", async () => {
  const { store, tatryId, run } = await tatryStore();
  const start = lastSeq();
  const steps: string[][] = [
    ["title", "Татры 2026"],
    ["dates", "2026-12-24", "2026-12-28"],
    ["day", "add", "27.12", "Термы вечером?"],
    ["day", "remove", "27.12", "1"],
    ["expense", "add", "45 PLN", "Parking", "--date", "2026-12-25"],
    ["section", "set", "Термы", "Варианты: Bania, Chochołowskie"],
    ["section", "append", "Термы", "Решить 26-го"],
    ["show"],
    ["help"],
  ];
  for (const argv of steps) {
    const result = await run(argv);
    assert.equal(result.exitCode, 0, `${argv.join(" ")} → ${result.stderr}`);
  }
  const bad = await run(["expense", "add", "abc", "x"]);
  assert.equal(bad.exitCode, 1);
  const trip = (await store.get(tatryId))!;
  assert.equal(trip.title, "Татры 2026");
  assert.equal(trip.sections["Термы"], "Варианты: Bania, Chochołowskie\nРешить 26-го");
  assert.equal(trip.days["2026-12-27"], undefined);

  const evidence = records(start, { invariant: "inv.travel.trip_commands.bounded" });
  printRecords(evidence, "BOUNDED OUTPUT EVIDENCE");
  assert.equal(evidence.length, steps.length + 1);
  assert.ok(evidence.every((record) => record.signal === "ok" && (record.value as number) <= OUTPUT_LIMIT));
});

test("a huge section still yields bounded show output", async () => {
  const { run } = await tatryStore();
  for (let index = 0; index < 60; index += 1) {
    assert.equal((await run(["expense", "add", "1", `Coffee number ${index} with a fairly long description to grow the output`])).exitCode, 0);
  }
  const start = lastSeq();
  const shown = await run(["show"]);
  assert.ok(shown.stdout!.length <= OUTPUT_LIMIT);
  const evidence = records(start, { invariant: "inv.travel.trip_commands.bounded" });
  printRecords(evidence, "BOUNDED SHOW EVIDENCE");
  assert.equal(evidence.at(-1)!.signal, "ok");
});
