/**
<module id="ui.trip_route" domain="dom.travel" layer="layer.ui" tech="tech.react">
  <purpose>Draw a playful, approximate picture of the trip route: stops in order on a wavy dashed line with dates, each opening its Google Maps link.</purpose>
  <context>Deliberately not a map (Gate 1: no interactive map, no geographic accuracy). Stops are spaced evenly; the line bobs up and down so the picture reads as a journey. The picture scales to the card width and scrolls sideways only below about 88px per stop.</context>
  <requirements refs="spec.trip.route_viz"/>
  <map>
    <entry name="TripRoute" kind="func">Horizontal route picture of a trip.</entry>
  </map>
</module>
*/
import type { RouteStop } from "../lib/trip-timeline.ts";

const GLYPH: Record<RouteStop["kind"], string> = { origin: "🏠", stay: "🛏", visit: "⛷", return: "🏁" };

function shortDate(iso: string | null): string {
  if (!iso) return "";
  return `${Number(iso.slice(8))}.${iso.slice(5, 7)}`;
}

export function TripRoute({ stops }: { stops: RouteStop[] }) {
  if (stops.length === 0) {
    return <p className="text-sm text-muted-foreground">Маршрут появится, когда в поездке будут места.</p>;
  }
  const step = 125;
  const width = Math.max(320, (stops.length - 1) * step + 120);
  const y = (index: number) => (index % 2 === 0 ? 62 : 38);
  const x = (index: number) => 60 + index * step;
  const path = stops
    .map((_stop, index) => {
      if (index === 0) return `M ${x(0)} ${y(0)}`;
      const midX = (x(index - 1) + x(index)) / 2;
      return `Q ${midX} ${index % 2 === 0 ? 8 : 92} ${x(index)} ${y(index)}`;
    })
    .join(" ");
  return (
    <div className="overflow-x-auto pb-1">
      <svg width="100%" viewBox={`0 0 ${width} 150`} style={{ minWidth: Math.min(width, stops.length * 88) }} role="img" aria-label="Маршрут поездки" className="block h-auto">
        <path d={path} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={2.5} strokeDasharray="6 7" strokeLinecap="round" />
        {stops.map((stop, index) => {
          const label = stop.name.split(",")[0]!.trim();
          const dates = stop.kind === "origin" ? shortDate(stop.to) : stop.kind === "return" ? shortDate(stop.from) : stop.from === stop.to ? shortDate(stop.from) : `${shortDate(stop.from)}–${shortDate(stop.to)}`;
          const body = (
            <g>
              <circle cx={x(index)} cy={y(index)} r={17} className={stop.kind === "visit" ? "fill-sky-500/15 stroke-sky-500" : stop.kind === "stay" ? "fill-emerald-500/15 stroke-emerald-500" : "fill-muted stroke-muted-foreground"} strokeWidth={1.5} />
              <text x={x(index)} y={y(index) + 5} textAnchor="middle" fontSize={15}>{GLYPH[stop.kind]}</text>
              <text x={x(index)} y={112} textAnchor="middle" fontSize={11.5} className="fill-foreground font-medium">{label.length > 18 ? `${label.slice(0, 17)}…` : label}</text>
              <text x={x(index)} y={128} textAnchor="middle" fontSize={10.5} className="fill-muted-foreground">{dates}</text>
            </g>
          );
          return stop.url ? (
            <a key={stop.key} href={stop.url} target="_blank" rel="noreferrer">
              <title>{`${stop.name} — открыть в Google Maps`}</title>
              {body}
            </a>
          ) : (
            <g key={stop.key}>{body}</g>
          );
        })}
      </svg>
    </div>
  );
}
