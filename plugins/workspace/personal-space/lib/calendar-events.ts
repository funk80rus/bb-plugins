/**
<module id="calendar.events" domain="dom.calendar dom.travel" layer="layer.service" tech="tech.node_stdlib">
  <purpose>Turn raw gcal results into the calendar choice, the events, and the trip bands and trip-day events that the Calendar and Trips views draw.</purpose>
  <context>All-day events carry dates with an exclusive end; timed events carry offsets and are converted to the view time zone (Europe/Warsaw by default) with Intl, the end made inclusive by subtracting one millisecond. Cancelled events are dropped. The primary calendar is the one gcal marks primary, otherwise the personal (non-group) calendar; the Russian holidays calendar is the second default. Trip-day evidence counts assignments with day-number arithmetic, independent of the string comparison the function uses.</context>
  <requirements refs="spec.cal.default_calendars spec.cal.events_window spec.trip.calendar_link"/>
  <map>
    <entry name="HOLIDAYS_RU" kind="const">Id of the Russian holidays calendar.</entry>
    <entry name="CalEvent" kind="class">One normalized event in local dates and times.</entry>
    <entry name="TripSpan" kind="class">Minimal trip shape needed for bands.</entry>
    <entry name="TripBand" kind="class">One trip drawn over its dates.</entry>
    <entry name="isPrimaryCalendar" kind="func">Whether a listed calendar is the user's own calendar.</entry>
    <entry name="selectCalendars" kind="func">Effective calendar selection from the listed calendars and the saved choice.</entry>
    <entry name="normalizeEvents" kind="func">De-duplicated, zone-normalized events of a window.</entry>
    <entry name="tripBands" kind="func">Bands for trips over their inclusive days.</entry>
    <entry name="eventsForDay" kind="func">Events that intersect one local day.</entry>
    <entry name="eventsByTripDay" kind="func">Events of each day of one trip, with link evidence.</entry>
  </map>
  <invariants>
    <invariant id="inv.calendar.events.defaults" checks="spec.cal.default_calendars" accepts="eq" proof="exp.cal.default_calendars" logs="cal.select.defaults"/>
    <invariant id="inv.calendar.events.window" checks="spec.cal.events_window" accepts="eq" proof="exp.cal.events_window" logs="cal.events.normalized"/>
    <invariant id="inv.calendar.events.trip_link" checks="spec.trip.calendar_link" accepts="eq" proof="exp.trip.calendar_link" logs="cal.trip.link cal.trip.bands"/>
  </invariants>
  <changes last="0.1.0 initial events normalization"/>
</module>
*/
import { moduleLogger } from "./grace-log.ts";
import type { CalendarInfo, RawEvent } from "./calendar-gateway.ts";

const log = moduleLogger("calendar.events", "dom.calendar", "layer.service", "lib/calendar-events.ts");

export const HOLIDAYS_RU = "ru.russian#holiday@group.v.calendar.google.com";

export type CalEvent = {
  key: string;
  calendarId: string;
  id: string;
  title: string;
  allDay: boolean;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  link: string | null;
  location: string | null;
};

export type TripSpan = { id: string; title: string; startDate: string; endDate: string };
export type TripBand = TripSpan & { days: string[] };

/** The user's own calendar: flagged primary, or an account calendar that is not a group calendar. */
export function isPrimaryCalendar(calendar: CalendarInfo): boolean {
  if (calendar.primary === true) return true;
  return !calendar.id.includes("#") && !calendar.id.endsWith("calendar.google.com") && calendar.id.includes("@");
}

/** Saved ids when the user chose; otherwise primary plus the Russian holidays calendar. */
export function selectCalendars(listed: CalendarInfo[], saved: string[] | null): string[] {
  if (saved !== null) {
    const known = new Set(listed.map((calendar) => calendar.id));
    return saved.filter((id) => known.has(id));
  }
  const selected = listed.filter((calendar) => isPrimaryCalendar(calendar) || calendar.id === HOLIDAYS_RU).map((calendar) => calendar.id).sort();
  // Independent expectation: the default set is "the account's own calendar(s)" by the gcal summary-equals-id rule, plus the holidays id.
  const expected = listed
    .filter((calendar) => calendar.primary === true || calendar.summary === calendar.id || calendar.id === HOLIDAYS_RU)
    .map((calendar) => calendar.id)
    .sort();
  log.check("cal.select.defaults", {
    claim: "spec.cal.default_calendars",
    invariant: "inv.calendar.events.defaults",
    expectation: "exp.cal.default_calendars",
    value: selected,
    expected,
    at: "selectCalendars",
    msg: "Without a saved choice the primary and Russian holidays calendars are selected.",
    attrs: { listed: listed.length },
  });
  return selected;
}

function localParts(ms: number, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

function previousDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Normalize raw events of several calendars; drops cancelled ones and duplicates. */
export function normalizeEvents(batches: { calendarId: string; events: RawEvent[] }[], timeZone = "Europe/Warsaw"): CalEvent[] {
  const seen = new Map<string, CalEvent>();
  for (const batch of batches) {
    for (const raw of batch.events) {
      if (raw.status === "cancelled" || !raw.start) continue;
      const key = `${batch.calendarId}:${raw.id}`;
      if (seen.has(key)) continue;
      let event: CalEvent | null = null;
      if (raw.start.date) {
        const endExclusive = raw.end?.date ?? raw.start.date;
        event = {
          key, calendarId: batch.calendarId, id: raw.id, title: raw.summary ?? "(no title)", allDay: true,
          startDate: raw.start.date, endDate: endExclusive > raw.start.date ? previousDay(endExclusive) : raw.start.date,
          startTime: null, endTime: null, link: raw.htmlLink ?? null, location: raw.location ?? null,
        };
      } else if (raw.start.dateTime) {
        const startMs = Date.parse(raw.start.dateTime);
        const endMs = raw.end?.dateTime ? Date.parse(raw.end.dateTime) : startMs;
        const start = localParts(startMs, timeZone);
        const end = localParts(endMs > startMs ? endMs - 1 : startMs, timeZone);
        event = {
          key, calendarId: batch.calendarId, id: raw.id, title: raw.summary ?? "(no title)", allDay: false,
          startDate: start.date, endDate: end.date, startTime: start.time, endTime: localParts(endMs, timeZone).time,
          link: raw.htmlLink ?? null, location: raw.location ?? null,
        };
      }
      if (event) seen.set(key, event);
    }
  }
  const events = [...seen.values()].sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.allDay === b.allDay ? (a.startTime ?? "").localeCompare(b.startTime ?? "") : a.allDay ? -1 : 1));
  const expected = new Set(batches.flatMap((batch) => batch.events.filter((raw) => raw.status !== "cancelled").map((raw) => `${batch.calendarId}:${raw.id}`))).size;
  log.check("cal.events.normalized", {
    claim: "spec.cal.events_window",
    invariant: "inv.calendar.events.window",
    expectation: "exp.cal.events_window",
    value: events.length,
    expected,
    at: "normalizeEvents",
    msg: "Every non-cancelled event of the selected calendars appears exactly once.",
    attrs: { calendars: batches.length, raw: batches.reduce((sum, batch) => sum + batch.events.length, 0), timeZone },
  });
  return events;
}

/** Events that intersect the local day iso. */
export function eventsForDay(events: CalEvent[], iso: string): CalEvent[] {
  return events.filter((event) => event.startDate <= iso && iso <= event.endDate);
}

function dayNo(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!) / 86_400_000;
}

function inclusiveDays(startDate: string, endDate: string): string[] {
  const days: string[] = [];
  for (let day = dayNo(startDate); day <= dayNo(endDate); day += 1) days.push(new Date(day * 86_400_000).toISOString().slice(0, 10));
  return days;
}

/** One band per trip covering its inclusive days. */
export function tripBands(trips: TripSpan[]): TripBand[] {
  const bands = trips.map((trip) => ({ ...trip, days: inclusiveDays(trip.startDate, trip.endDate) }));
  log.check("cal.trip.bands", {
    claim: "spec.trip.calendar_link",
    invariant: "inv.calendar.events.trip_link",
    expectation: "exp.trip.calendar_link",
    value: bands.reduce((sum, band) => sum + band.days.length, 0),
    expected: trips.reduce((sum, trip) => sum + Math.max(0, dayNo(trip.endDate) - dayNo(trip.startDate) + 1), 0),
    at: "tripBands",
    msg: "Each trip band covers exactly its inclusive days.",
    attrs: { trips: trips.length },
  });
  return bands;
}

/** Events per day of a trip. */
export function eventsByTripDay(events: CalEvent[], trip: TripSpan): Record<string, CalEvent[]> {
  const byDay: Record<string, CalEvent[]> = {};
  for (const day of inclusiveDays(trip.startDate, trip.endDate)) byDay[day] = eventsForDay(events, day);
  const assigned = Object.values(byDay).reduce((sum, list) => sum + list.length, 0);
  const tripStart = dayNo(trip.startDate);
  const tripEnd = dayNo(trip.endDate);
  const expected = events.reduce((sum, event) => {
    const overlap = Math.min(tripEnd, dayNo(event.endDate)) - Math.max(tripStart, dayNo(event.startDate)) + 1;
    return sum + Math.max(0, overlap);
  }, 0);
  log.check("cal.trip.link", {
    claim: "spec.trip.calendar_link",
    invariant: "inv.calendar.events.trip_link",
    expectation: "exp.trip.calendar_link",
    value: assigned,
    expected,
    at: "eventsByTripDay",
    msg: "Every calendar event appears on each trip day it intersects, and nowhere else.",
    attrs: { trip: trip.id, events: events.length },
  });
  return byDay;
}
