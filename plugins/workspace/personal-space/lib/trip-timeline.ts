/**
<module id="travel.trip_timeline" domain="dom.travel" layer="layer.service" tech="tech.node_stdlib">
  <purpose>Build the day-by-day timeline and the ordered route stops the trip card draws, so the user sees every day of the trip with where they sleep and what is planned.</purpose>
  <context>A stay covers the nights from its from-date to the day before its to-date; on the to-date the user checks out (the next stay or the way home). Visits are shown on each day of their range; in the route a visit precedes a stay that starts the same day. The route starts and ends at the origin when one is set. The day count is proven against the inclusive day difference computed with Date.UTC, independent of the loop that builds the days.</context>
  <requirements refs="spec.trip.timeline spec.trip.route_viz"/>
  <map>
    <entry name="TimelineDay" kind="class">One day of the trip.</entry>
    <entry name="RouteStop" kind="class">One stop of the route view.</entry>
    <entry name="buildTimeline" kind="func">One entry per inclusive trip day with stay, check-out, visits and plans.</entry>
    <entry name="buildRoute" kind="func">Ordered stops with date ranges and map links for the route view.</entry>
  </map>
  <invariants>
    <invariant id="inv.travel.trip_timeline.day_count" checks="spec.trip.timeline" accepts="eq" proof="exp.trip.timeline" logs="trip.timeline.days"/>
  </invariants>
  <changes last="0.1.0 initial timeline and route"/>
</module>
*/
import { moduleLogger } from "./grace-log.ts";
import { dayNumber, isoFromDayNumber, type Place, type Trip } from "./trip-model.ts";

const log = moduleLogger("travel.trip_timeline", "dom.travel", "layer.service", "lib/trip-timeline.ts");

export type TimelineDay = {
  date: string;
  index: number;
  stay: Place | null;
  checkOut: Place | null;
  visits: Place[];
  plans: string[];
};

export type RouteStop = {
  key: string;
  name: string;
  url: string | null;
  from: string | null;
  to: string | null;
  kind: "origin" | "stay" | "visit" | "return";
};

/** Every day from startDate to endDate inclusive. */
export function buildTimeline(trip: Trip): TimelineDay[] {
  const days: TimelineDay[] = [];
  let cursor = trip.startDate;
  let index = 0;
  while (cursor <= trip.endDate) {
    const date = cursor;
    days.push({
      date,
      index,
      stay: trip.places.find((place) => place.kind === "stay" && place.from <= date && date < place.to) ?? null,
      checkOut: trip.places.find((place) => place.kind === "stay" && place.to === date) ?? null,
      visits: trip.places.filter((place) => place.kind === "visit" && place.from <= date && date <= place.to),
      plans: trip.days[date] ?? [],
    });
    index += 1;
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    cursor = next.toISOString().slice(0, 10);
  }
  const expected = trip.endDate >= trip.startDate ? dayNumber(trip.endDate) - dayNumber(trip.startDate) + 1 : 0;
  log.check("trip.timeline.days", {
    claim: "spec.trip.timeline",
    invariant: "inv.travel.trip_timeline.day_count",
    expectation: "exp.trip.timeline",
    value: days.length,
    expected,
    at: "buildTimeline",
    msg: "Timeline has one entry per inclusive trip day.",
    attrs: { start: trip.startDate, end: trip.endDate, first: days[0]?.date, last: days.at(-1)?.date, last_from_number: isoFromDayNumber(dayNumber(trip.endDate)) },
  });
  return days;
}

/** Origin, stays and visits in date order, and the way back to the origin. */
export function buildRoute(trip: Trip): RouteStop[] {
  const stops: RouteStop[] = [];
  if (trip.origin) {
    stops.push({ key: "origin", name: trip.origin.name, url: trip.origin.url ?? null, from: null, to: trip.startDate, kind: "origin" });
  }
  // On a shared date the day's visits come before the stay the user arrives at that evening.
  const places = [...trip.places].sort((a, b) => a.from.localeCompare(b.from) || (a.kind === b.kind ? 0 : a.kind === "visit" ? -1 : 1));
  for (const place of places) {
    stops.push({ key: place.id, name: place.name, url: place.url ?? null, from: place.from, to: place.to, kind: place.kind });
  }
  if (trip.origin) {
    stops.push({ key: "return", name: trip.origin.name, url: trip.origin.url ?? null, from: trip.endDate, to: null, kind: "return" });
  }
  return stops;
}
