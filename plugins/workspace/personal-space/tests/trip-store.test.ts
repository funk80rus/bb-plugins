/** Tests for spec.trip.core_model (inv.travel.trip_store.atomic_write) and the trip_model parsers. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSeq, printRecords, records } from "../lib/grace-log.ts";
import { parseAmount, parseDate } from "../lib/trip-model.ts";
import { memoryKv, TripStore } from "../lib/trip-store.ts";

const INV = "inv.travel.trip_store.atomic_write";

test("invalid writes are rejected and leave the stored trip unchanged", async () => {
  const store = new TripStore(memoryKv());
  const start = lastSeq();
  const created = await store.create({ title: "Test trip", startDate: "2026-12-24", endDate: "2026-12-28" });
  assert.ok(created.ok);
  const id = created.trip.id;
  const stored = JSON.stringify(await store.get(id));

  const badEnd = await store.update(id, (draft) => { draft.endDate = "2026-12-20"; }, "bad end");
  const badStay = await store.update(id, (draft) => {
    draft.places.push({ id: "p1", name: "Far away", kind: "stay", from: "2026-12-29", to: "2026-12-30" });
  }, "stay outside");
  const badAmount = await store.update(id, (draft) => {
    draft.expenses.push({ id: "e1", amountMinor: -5, currency: "PLN", note: "neg", createdAt: "x" });
  }, "negative amount");
  const badCurrency = await store.update(id, (draft) => { draft.currency = "zloty"; }, "bad currency");
  const badDate = await store.update(id, (draft) => { draft.startDate = "2026-02-30"; }, "bad date");

  for (const result of [badEnd, badStay, badAmount, badCurrency, badDate]) assert.equal(result.ok, false);
  assert.equal(JSON.stringify(await store.get(id)), stored, "rejected writes must not change the stored trip");

  const good = await store.update(id, (draft) => { draft.sections["Термы"] = "Найти термы рядом"; }, "good section");
  assert.ok(good.ok);

  const evidence = records(start, { invariant: INV });
  printRecords(evidence, "ATOMIC WRITE EVIDENCE");
  assert.equal(evidence.length, 7, "create + 5 rejected + 1 accepted");
  assert.ok(evidence.every((record) => record.signal === "ok" && record.value === true));
  assert.equal(evidence.filter((record) => (record.attrs as { accepted: boolean }).accepted === false).length, 5);
});

test("a trip can be marked as having taken place and reopened; older trips without the mark stay valid", async () => {
  const kv = memoryKv();
  const store = new TripStore(kv);
  const created = await store.create({ title: "Old trip", startDate: "2026-12-24", endDate: "2026-12-28" });
  assert.ok(created.ok);
  const id = created.trip.id;
  assert.equal("completedAt" in created.trip, false, "a new trip is stored without the mark, like trips saved before it existed");

  const done = await store.update(id, (draft) => { draft.completedAt = "2026-12-28T20:00:00.000Z"; }, "complete");
  assert.ok(done.ok);
  assert.equal((await store.get(id))!.completedAt, "2026-12-28T20:00:00.000Z");
  const noted = await store.update(id, (draft) => { draft.sections["Итог"] = "Хорошо съездили"; }, "later note");
  assert.ok(noted.ok);
  assert.equal((await store.get(id))!.completedAt, "2026-12-28T20:00:00.000Z", "later changes keep the mark");
  assert.ok((await store.update(id, (draft) => { draft.completedAt = null; }, "reopen")).ok);
  assert.equal((await store.get(id))!.completedAt, null);
});

test("amount and date parsers accept the user's formats", () => {
  assert.deepEqual(parseAmount("120"), { minor: 12000, currency: null });
  assert.deepEqual(parseAmount("120,50"), { minor: 12050, currency: null });
  assert.deepEqual(parseAmount("120.5 PLN"), { minor: 12050, currency: "PLN" });
  assert.deepEqual(parseAmount("1 200 zł"), { minor: 120000, currency: "PLN" });
  assert.equal(parseAmount("-3"), null);
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseDate("25.12", "2026-12-24"), "2026-12-25");
  assert.equal(parseDate("2026-12-27"), "2026-12-27");
  assert.equal(parseDate("31.02", "2026-12-24"), null);
});
