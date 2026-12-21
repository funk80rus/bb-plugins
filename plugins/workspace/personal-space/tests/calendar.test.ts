/** Tests for spec.cal.default_calendars, spec.cal.events_window, spec.cal.read_only, spec.cal.gateway_scope and spec.trip.calendar_link (inv.calendar.*). Synthetic calendar data only. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSeq, printRecords, records } from "../lib/grace-log.ts";
import { CalendarGateway, type CalendarInfo, type GatewayPort, type RawEvent } from "../lib/calendar-gateway.ts";
import { eventsByTripDay, HOLIDAYS_RU, normalizeEvents, selectCalendars, tripBands } from "../lib/calendar-events.ts";

const LISTED: CalendarInfo[] = [
  { id: "me@example.com", summary: "me@example.com", timeZone: "Europe/Warsaw" },
  { id: HOLIDAYS_RU, summary: "Праздники России", timeZone: "Europe/Warsaw" },
  { id: "c_aaa@group.calendar.google.com", summary: "Course A", timeZone: "Europe/Moscow" },
  { id: "c_bbb@group.calendar.google.com", summary: "Course B", timeZone: "Europe/Moscow" },
];

function fakeGateway(events: Record<string, RawEvent[][]>) {
  let globalDefault = false;
  const calls: { threadId: string; tool: string; args: Record<string, unknown> }[] = [];
  const access: string[] = [];
  const port: GatewayPort = {
    async connectionDefault() {
      return globalDefault;
    },
    async setThreadAccess(threadId) {
      access.push(threadId);
    },
    async callTool(threadId, _connection, tool, args) {
      calls.push({ threadId, tool, args });
      if (tool === "list_calendars") return { calendars: LISTED };
      const pages = events[String(args.calendarId)] ?? [[]];
      const index = args.pageToken ? Number(args.pageToken) : 0;
      return { events: pages[index] ?? [], ...(index + 1 < pages.length ? { nextPageToken: String(index + 1) } : {}) };
    },
  };
  return { port, calls, access, setGlobal: (value: boolean) => { globalDefault = value; } };
}

test("default selection is the primary calendar plus Russian holidays; a saved choice wins", () => {
  const start = lastSeq();
  assert.deepEqual(selectCalendars(LISTED, null), [HOLIDAYS_RU, "me@example.com"].sort());
  assert.deepEqual(selectCalendars(LISTED, ["c_aaa@group.calendar.google.com", "gone@example.com"]), ["c_aaa@group.calendar.google.com"]);
  const evidence = records(start, { invariant: "inv.calendar.events.defaults" });
  printRecords(evidence, "DEFAULT CALENDARS EVIDENCE");
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0]!.signal, "ok");
});

test("gateway switches gcal on for the service thread only and calls read tools only", async () => {
  const fake = fakeGateway({ "me@example.com": [[{ id: "a", summary: "A", start: { date: "2026-12-25" }, end: { date: "2026-12-26" } }], [{ id: "b", summary: "B", start: { date: "2026-12-26" }, end: { date: "2026-12-27" } }]] });
  const gateway = new CalendarGateway(fake.port, async () => "thr_service");
  const start = lastSeq();
  const calendars = await gateway.listCalendars();
  const events = await gateway.listEvents("me@example.com", "2026-12-01T00:00:00", "2027-01-01T00:00:00");
  await assert.rejects(gateway.call("create_event", { summary: "nope" }), /only reads/);
  await assert.rejects(gateway.call("delete_event", { eventId: "a" }), /only reads/);

  assert.equal(calendars.length, 4);
  assert.deepEqual(events.map((event) => event.id), ["a", "b"], "both pages are read");
  assert.deepEqual(fake.access, ["thr_service"], "access is switched once, for the service thread");
  assert.ok(fake.calls.every((call) => call.threadId === "thr_service" && ["list_calendars", "list_events"].includes(call.tool)));
  assert.ok(fake.calls.filter((call) => call.tool === "list_events").every((call) => !String(call.args.startTime).endsWith("Z")));

  const scope = records(start, { invariant: "inv.calendar.gateway.scope" });
  const readOnly = records(start, { invariant: "inv.calendar.gateway.read_only" });
  printRecords([...scope, ...readOnly], "GATEWAY EVIDENCE");
  assert.equal(scope.length, 1);
  assert.equal(scope[0]!.signal, "ok");
  assert.equal(scope[0]!.value, false);
  assert.equal(readOnly.length, 5, "1 list_calendars + 2 list_events pages + 2 refused writes");
  assert.ok(readOnly.every((record) => record.signal === "ok"));
});

test("events are normalized to Warsaw time without losses or duplicates", () => {
  const batches = [
    {
      calendarId: "me@example.com",
      events: [
        { id: "t1", summary: "Call", status: "confirmed", start: { dateTime: "2026-12-24T23:30:00Z" }, end: { dateTime: "2026-12-25T00:30:00Z" } },
        { id: "t1", summary: "Call duplicate page", status: "confirmed", start: { dateTime: "2026-12-24T23:30:00Z" }, end: { dateTime: "2026-12-25T00:30:00Z" } },
        { id: "x", summary: "Cancelled", status: "cancelled", start: { date: "2026-12-26" }, end: { date: "2026-12-27" } },
        { id: "ad", summary: "Two-day thing", start: { date: "2026-12-27" }, end: { date: "2026-12-29" } },
      ] satisfies RawEvent[],
    },
    { calendarId: HOLIDAYS_RU, events: [{ id: "ny", summary: "Новый год", start: { date: "2026-12-31" }, end: { date: "2027-01-01" } }] satisfies RawEvent[] },
  ];
  const start = lastSeq();
  const events = normalizeEvents(batches);
  const evidence = records(start, { invariant: "inv.calendar.events.window" });
  printRecords(evidence, "EVENTS WINDOW EVIDENCE");
  assert.equal(evidence[0]!.signal, "ok");
  assert.equal(events.length, 3);
  const call = events.find((event) => event.id === "t1")!;
  assert.equal(call.startDate, "2026-12-25", "23:30Z is 00:30 in Warsaw the next day");
  assert.equal(call.startTime, "00:30");
  const twoDay = events.find((event) => event.id === "ad")!;
  assert.equal(twoDay.endDate, "2026-12-28", "exclusive all-day end becomes inclusive");
});

test("trips become bands and each trip day gets the events it intersects", () => {
  const trip = { id: "t", title: "Татры", startDate: "2026-12-24", endDate: "2026-12-28" };
  const events = normalizeEvents([{ calendarId: "me@example.com", events: [
    { id: "e1", summary: "Before", start: { date: "2026-12-20" }, end: { date: "2026-12-25" } },
    { id: "e2", summary: "Inside", start: { dateTime: "2026-12-26T09:00:00+01:00" }, end: { dateTime: "2026-12-26T10:00:00+01:00" } },
    { id: "e3", summary: "Across end", start: { date: "2026-12-28" }, end: { date: "2027-01-02" } },
    { id: "e4", summary: "After", start: { date: "2027-01-05" }, end: { date: "2027-01-06" } },
  ] }]);
  const start = lastSeq();
  const bands = tripBands([trip, { id: "u", title: "Year turn", startDate: "2026-12-30", endDate: "2027-01-02" }]);
  const byDay = eventsByTripDay(events, trip);
  const evidence = records(start, { invariant: "inv.calendar.events.trip_link" });
  printRecords(evidence, "TRIP LINK EVIDENCE");
  assert.equal(evidence.length, 2);
  assert.ok(evidence.every((record) => record.signal === "ok"));
  assert.equal(bands[0]!.days.length, 5);
  assert.deepEqual(bands[1]!.days, ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(byDay["2026-12-24"]!.map((event) => event.id), ["e1"]);
  assert.deepEqual(byDay["2026-12-26"]!.map((event) => event.id), ["e2"]);
  assert.deepEqual(byDay["2026-12-28"]!.map((event) => event.id), ["e3"]);
  assert.ok(!Object.values(byDay).flat().some((event) => event.id === "e4"));
});
