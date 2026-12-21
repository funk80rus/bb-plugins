/** Tests for spec.trip.timeline (inv.travel.trip_timeline.day_count), spec.trip.budget (inv.travel.trip_budget.spent_sum) and the route stops. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSeq, printRecords, records } from "../lib/grace-log.ts";
import { summarizeBudget, formatMoney } from "../lib/trip-budget.ts";
import { buildRoute, buildTimeline } from "../lib/trip-timeline.ts";
import { tatryStore } from "./trip-fixtures.ts";

test("timeline has every inclusive day with the right stay", async () => {
  const { store, tatryId } = await tatryStore();
  const trip = (await store.get(tatryId))!;
  const start = lastSeq();
  const days = buildTimeline(trip);
  const evidence = records(start, { invariant: "inv.travel.trip_timeline.day_count" });
  printRecords(evidence, "TIMELINE EVIDENCE");
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0]!.signal, "ok");
  assert.equal(evidence[0]!.value, 5);
  assert.deepEqual(days.map((day) => day.date), ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"]);
  assert.match(days[0]!.stay!.name, /Zakopane/);
  assert.match(days[3]!.stay!.name, /Szczawnica/);
  assert.match(days[3]!.checkOut!.name, /Zakopane/);
  assert.equal(days[4]!.stay, null);
  assert.equal(days[1]!.visits.length, 1);
  assert.deepEqual(days[1]!.plans, ["Катаемся на Gubałówka"]);
});

test("timeline crosses a month and year boundary", async () => {
  const { store, otherId } = await tatryStore();
  const updated = await store.update(otherId, (draft) => { draft.startDate = "2026-12-30"; draft.endDate = "2027-01-02"; });
  assert.ok(updated.ok);
  const start = lastSeq();
  const days = buildTimeline(updated.trip);
  const evidence = records(start, { invariant: "inv.travel.trip_timeline.day_count" });
  printRecords(evidence, "TIMELINE YEAR EVIDENCE");
  assert.equal(evidence[0]!.signal, "ok");
  assert.equal(days.length, 4);
});

test("spent equals the sum of expenses and remaining follows the budget", async () => {
  const { store, tatryId, run } = await tatryStore();
  for (const argv of [
    ["expense", "add", "450", "Ski passes", "--date", "25.12", "--category", "ski"],
    ["expense", "add", "89,90", "Dinner", "--date", "25.12", "--category", "food"],
    ["expense", "add", "120.5", "Fuel", "--category", "transport"],
  ]) assert.equal((await run(argv)).exitCode, 0);
  const trip = (await store.get(tatryId))!;
  const start = lastSeq();
  const summary = summarizeBudget(trip);
  const evidence = records(start, { invariant: "inv.travel.trip_budget.spent_sum" });
  printRecords(evidence, "BUDGET EVIDENCE");
  assert.equal(evidence[0]!.signal, "ok");
  assert.equal(summary.spentMinor, 45000 + 8990 + 12050);
  assert.equal(summary.remainingMinor, 400000 - 66040);
  assert.equal(formatMoney(summary.spentMinor, "PLN"), "660,40 PLN");
  assert.equal(formatMoney(400000, "PLN"), "4 000 PLN");
});

test("route runs from the origin through stays and visits back home", async () => {
  const { store, tatryId } = await tatryStore();
  const route = buildRoute((await store.get(tatryId))!);
  assert.deepEqual(route.map((stop) => stop.kind), ["origin", "stay", "visit", "visit", "stay", "return"]);
  assert.equal(route[0]!.name, "Warszawa");
  assert.equal(route.at(-1)!.name, "Warszawa");
  assert.ok(route.filter((stop) => stop.kind !== "origin" && stop.kind !== "return").every((stop) => stop.url?.startsWith("https://maps.example.com/")));
});
