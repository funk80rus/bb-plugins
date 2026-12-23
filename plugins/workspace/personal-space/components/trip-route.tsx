/**
<module id="ui.trip_route" domain="dom.travel" layer="layer.ui" tech="tech.react">
  <purpose>Draw the trip route: an interactive zoomable map of Poland when every stop has coordinates in its map link, otherwise a simple wavy route picture.</purpose>
  <context>Coordinates come from the stop's map URL (a Google Maps link with query=lat,lng or @lat,lng), so no extra trip fields are needed. The map opens zoomed to the main zone (stops other than the origin), with buttons for the whole country and zoom; wheel zooms, dragging pans. Stops with the same place and dates are merged; every map pin and every chip opens its Google Maps link in a new tab.</context>
  <requirements refs="spec.trip.route_viz"/>
  <map>
    <entry name="TripRoute" kind="func">Interactive route map, or the simple route picture when stops have no coordinates.</entry>
  </map>
</module>
*/
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { decodeLine, type RoadMap } from "../lib/road-map.ts";
import type { RouteStop } from "../lib/trip-timeline.ts";

const GLYPH: Record<RouteStop["kind"], string> = { origin: "🏠", stay: "🛏", visit: "⛷", return: "🏁" };

const W = 760;
const H = 460;
const PAD = 20;
const LON_MIN = 14.128613;
const LON_MAX = 24.105762;
const LAT_MIN = 49.020752;
const LAT_MAX = 54.838184;
const K = Math.cos((52 * Math.PI) / 180);
const S = Math.min((W - 2 * PAD) / ((LON_MAX - LON_MIN) * K), (H - 2 * PAD) / (LAT_MAX - LAT_MIN));
const OX = PAD + (W - 2 * PAD - (LON_MAX - LON_MIN) * K * S) / 2;
const OY = PAD + (H - 2 * PAD - (LAT_MAX - LAT_MIN) * S) / 2;

const POLAND_PATH = "M 579.5 259.7 L 581.9 264.7 L 582.8 268.6 L 581.8 271.7 L 582.1 274.7 L 584.2 278.0 L 591.0 288.0 L 594.3 297.6 L 596.4 301.4 L 601.3 306.3 L 601.7 308.3 L 599.8 310.1 L 598.2 310.4 L 596.9 310.9 L 596.1 312.6 L 597.4 314.4 L 599.1 317.1 L 601.2 324.8 L 601.0 331.0 L 599.4 332.6 L 597.3 336.3 L 595.8 339.7 L 584.2 342.1 L 581.4 345.7 L 575.1 352.7 L 570.7 356.7 L 564.3 364.0 L 554.2 376.6 L 550.5 381.8 L 547.7 386.2 L 539.5 397.7 L 537.0 402.6 L 537.5 406.6 L 540.1 416.0 L 540.7 420.2 L 540.2 424.1 L 539.4 427.6 L 539.5 429.1 L 541.9 431.7 L 545.8 435.6 L 546.0 437.0 L 545.5 438.7 L 544.1 440.0 L 539.3 438.6 L 533.9 435.9 L 532.1 436.2 L 529.2 435.6 L 517.1 430.4 L 509.0 426.4 L 508.2 423.7 L 506.7 419.9 L 503.3 416.7 L 495.3 413.9 L 492.1 411.8 L 479.3 410.5 L 473.7 410.5 L 469.7 411.4 L 467.2 411.3 L 463.7 417.0 L 461.3 418.6 L 457.8 418.8 L 454.8 417.8 L 451.6 414.8 L 446.6 413.2 L 443.0 414.0 L 440.3 413.3 L 438.0 413.2 L 437.2 413.8 L 435.4 413.7 L 432.7 415.1 L 429.8 417.1 L 426.5 418.7 L 424.0 422.0 L 421.8 428.4 L 415.5 425.5 L 413.4 426.8 L 410.5 427.6 L 408.4 426.7 L 408.9 424.5 L 409.8 422.0 L 409.8 418.5 L 409.2 414.6 L 407.2 413.4 L 404.3 412.9 L 402.8 412.1 L 402.6 410.9 L 401.2 409.2 L 398.6 405.1 L 396.1 399.9 L 394.4 398.3 L 392.0 400.8 L 388.2 403.6 L 385.9 404.6 L 381.4 412.6 L 373.4 412.9 L 372.9 409.1 L 372.0 405.5 L 367.3 404.6 L 367.2 402.5 L 366.2 397.2 L 356.8 386.8 L 355.6 382.4 L 356.0 380.8 L 355.3 378.0 L 353.3 376.3 L 345.8 374.4 L 343.9 375.5 L 342.2 374.3 L 339.5 371.8 L 334.8 369.8 L 334.2 368.8 L 332.5 367.0 L 331.6 366.8 L 331.0 367.8 L 329.6 369.4 L 324.8 371.3 L 322.8 370.5 L 321.1 368.8 L 319.1 365.2 L 316.2 362.0 L 313.8 360.9 L 312.4 359.2 L 312.1 357.9 L 317.4 355.3 L 318.6 352.6 L 317.9 347.7 L 317.1 347.1 L 315.0 348.8 L 310.5 350.2 L 306.4 350.9 L 304.4 350.9 L 292.6 342.0 L 285.0 339.3 L 280.6 338.5 L 280.1 339.4 L 282.1 344.4 L 285.6 350.6 L 285.4 352.2 L 281.2 354.7 L 278.9 355.8 L 276.1 358.0 L 273.7 360.9 L 271.6 362.3 L 269.9 361.9 L 268.0 360.5 L 263.1 351.4 L 257.0 344.4 L 256.3 342.8 L 254.4 342.5 L 251.7 340.8 L 250.8 338.7 L 252.1 336.5 L 254.0 334.4 L 257.3 333.2 L 258.3 332.0 L 258.9 330.2 L 260.1 327.9 L 259.8 327.1 L 257.4 324.4 L 254.0 322.0 L 244.4 323.8 L 241.8 325.1 L 240.3 323.4 L 239.2 320.9 L 236.7 320.4 L 233.4 318.1 L 229.5 315.9 L 225.6 315.2 L 217.6 312.0 L 214.5 311.8 L 212.7 310.7 L 210.9 308.2 L 209.3 305.6 L 208.5 300.1 L 202.6 297.6 L 196.7 296.1 L 196.3 296.9 L 196.5 302.4 L 196.2 305.3 L 192.4 307.1 L 188.5 307.3 L 188.7 306.4 L 193.3 296.5 L 195.4 290.2 L 197.7 278.9 L 194.9 269.9 L 194.1 265.7 L 192.8 263.7 L 184.8 259.3 L 184.1 257.8 L 185.4 251.8 L 184.8 249.3 L 182.8 246.7 L 180.3 241.5 L 179.3 237.0 L 182.5 231.8 L 183.3 227.9 L 184.8 222.7 L 185.8 219.8 L 186.0 219.0 L 183.9 217.0 L 183.3 214.1 L 183.9 209.9 L 182.8 206.9 L 179.9 204.9 L 178.1 202.2 L 177.2 198.9 L 177.9 193.8 L 180.1 186.8 L 175.4 178.3 L 163.8 168.4 L 158.3 161.5 L 158.7 157.6 L 161.2 154.0 L 165.6 150.8 L 168.9 145.1 L 170.8 138.3 L 170.9 137.1 L 171.0 132.2 L 165.8 112.5 L 165.0 107.6 L 164.4 101.7 L 164.1 100.0 L 174.2 104.2 L 178.5 106.6 L 178.0 103.9 L 177.1 101.6 L 177.7 98.3 L 177.4 93.3 L 168.1 90.7 L 162.0 89.8 L 161.4 86.4 L 161.9 84.1 L 163.6 85.4 L 169.6 86.0 L 184.4 79.2 L 209.8 70.4 L 237.0 62.2 L 243.3 61.3 L 249.7 59.5 L 252.1 56.5 L 254.4 54.4 L 258.1 49.0 L 266.3 40.5 L 280.8 37.5 L 286.2 33.5 L 297.5 27.8 L 323.4 21.6 L 334.1 20.2 L 344.7 20.0 L 354.1 25.0 L 364.1 31.1 L 365.9 34.8 L 360.5 32.5 L 352.6 27.0 L 349.7 26.7 L 356.4 43.5 L 360.1 49.4 L 367.5 53.8 L 373.7 55.3 L 392.9 52.6 L 399.7 49.1 L 401.7 47.4 L 403.4 48.2 L 415.9 49.2 L 428.5 50.1 L 448.8 51.2 L 469.9 52.2 L 491.9 53.3 L 515.6 54.5 L 540.7 55.2 L 542.2 54.8 L 544.8 51.9 L 547.9 52.3 L 551.6 54.1 L 553.3 55.4 L 554.0 56.8 L 554.5 58.6 L 556.5 58.9 L 560.2 60.2 L 565.1 63.2 L 569.0 66.0 L 572.7 70.2 L 574.0 74.8 L 574.1 80.1 L 573.8 83.5 L 574.1 84.9 L 579.2 109.4 L 587.7 133.1 L 590.8 144.6 L 592.0 150.7 L 593.0 159.6 L 593.3 165.8 L 593.3 169.3 L 592.6 174.1 L 590.1 177.0 L 573.9 185.1 L 570.9 187.6 L 566.1 194.0 L 561.7 200.5 L 560.6 202.7 L 560.4 204.2 L 561.3 206.4 L 567.1 209.9 L 573.0 212.7 L 574.9 214.8 L 579.2 217.5 L 580.7 219.9 L 581.6 222.0 L 581.5 226.9 L 579.6 233.6 L 580.4 238.7 L 578.4 242.1 L 576.8 245.8 L 576.6 252.4 L 579.5 259.7";

type LatLng = { lat: number; lng: number };

function coordsFromUrl(url: string | null): LatLng | null {
  if (!url) return null;
  const query = /[?&](?:query|q|ll)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i.exec(url);
  if (query) return { lat: Number(query[1]), lng: Number(query[2]) };
  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url);
  if (at) return { lat: Number(at[1]), lng: Number(at[2]) };
  return null;
}

function project(point: LatLng): { x: number; y: number } {
  return { x: OX + (point.lng - LON_MIN) * K * S, y: OY + (LAT_MAX - point.lat) * S };
}

function shortDate(iso: string | null): string {
  if (!iso) return "";
  return `${Number(iso.slice(8))}.${iso.slice(5, 7)}`;
}

function dateLabel(stop: RouteStop): string {
  if (stop.kind === "origin" || stop.kind === "return") return "старт и финиш";
  if (!stop.from) return "";
  return stop.from === stop.to ? shortDate(stop.from) : `${shortDate(stop.from)}–${shortDate(stop.to)}`;
}

type Pin = {
  key: string;
  name: string;
  url: string | null;
  from: string | null;
  to: string | null;
  x: number;
  y: number;
  dates: string[];
  originLike: boolean;
};

type View = { scale: number; tx: number; ty: number };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function zoomAt(view: View, px: number, py: number, factor: number): View {
  const scale = clamp(view.scale * factor, 0.75, 320);
  const ratio = scale / view.scale;
  return { scale, tx: px - (px - view.tx) * ratio, ty: py - (py - view.ty) * ratio };
}

function focusView(pins: Pin[], detailed: boolean): View {
  const core = pins.some((pin) => !pin.originLike) ? pins.filter((pin) => !pin.originLike) : pins;
  const xs = core.map((pin) => pin.x);
  const ys = core.map((pin) => pin.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const fraction = detailed ? 0.49 : 0.62;
  const scale = clamp(Math.min((W * fraction) / Math.max(maxX - minX, 1), (H * fraction) / Math.max(maxY - minY, 1)), 1, detailed ? 110 : 13);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return { scale, tx: W / 2 - cx * scale, ty: H / 2 - cy * scale + (detailed ? 40 : 0) };
}

type MapProps = { stops: RouteStop[]; road?: RoadMap | null };

function linePath(encoded: string) {
  return "M" + decodeLine(encoded).map(point => {
    const { x, y } = project(point);
    return x.toFixed(4) + "," + y.toFixed(4);
  }).join(" ");
}

function TripMap({ stops, road }: MapProps) {
  const layers = useMemo(() => road && ({
    route: linePath(road.route),
    roads: road.roads.map(linePath).join(""),
    rivers: road.rivers.map(linePath).join(""),
  }), [road]);
  const pins = useMemo<Pin[]>(() => {
    const list: Pin[] = [];
    const index = new Map<string, Pin>();
    for (const stop of stops) {
      const access = road?.access[stop.key];
      const url = access ? "https://www.google.com/maps/search/?api=1&query=" + access.join(",") : stop.url;
      const coords = coordsFromUrl(url);
      if (!coords) continue;
      const point = project(coords);
      const name = stop.name.split(",")[0]!.trim();
      const key = `${Math.round(point.x)}:${Math.round(point.y)}:${name}`;
      const originLike = stop.kind === "origin" || stop.kind === "return";
      let pin = index.get(key);
      if (!pin) {
        pin = { key, name, url, from: stop.from, to: stop.to, x: point.x, y: point.y, dates: [], originLike };
        index.set(key, pin);
        list.push(pin);
      }
      const label = dateLabel(stop);
      if (label && !pin.dates.includes(label)) pin.dates.push(label);
      if (!pin.url) pin.url = stop.url;
    }
    return list;
  }, [stops, road]);

  const initial = useMemo(() => focusView(pins, !!road), [pins, road]);
  const [view, setView] = useState<View>(initial);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragRef = useRef<{ id: number; startX: number; startY: number; tx: number; ty: number; moved: boolean } | null>(null);
  const movedRef = useRef(false);

  const routePath = useMemo(() => {
    if (layers) return layers.route;
    const coords = stops.map((stop) => coordsFromUrl(stop.url)).filter((value): value is LatLng => value !== null);
    return coords.map((point, index) => {
      const p = project(point);
      return `${index === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }).join(" ");
  }, [stops, layers]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = ((event.clientX - rect.left) * W) / rect.width;
      const py = ((event.clientY - rect.top) * H) / rect.height;
      setView((current) => zoomAt(current, px, py, Math.exp(-event.deltaY * 0.0015)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const toBase = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) * W) / rect.width, y: ((event.clientY - rect.top) * H) / rect.height };
  };

  const showLabels = view.scale >= 5;
  const km = [1, 2, 5, 10, 20, 50, 100, 200].find(n => n * S * view.scale / 111 >= 56) ?? 200;
  const labels: { x: number; y: number; width: number }[] = [];
  const bar = km * S * view.scale / 111;

  return (
    <div>
      <div className="relative overflow-hidden rounded-lg border border-border bg-background">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full touch-none select-none text-foreground"
          role="group"
          aria-label="Карта маршрута поездки"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            const point = toBase(event);
            movedRef.current = false;
            dragRef.current = { id: event.pointerId, startX: point.x, startY: point.y, tx: viewRef.current.tx, ty: viewRef.current.ty, moved: false };
            if (!(event.target as Element).closest("a, .cursor-pointer")) event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.id !== event.pointerId) return;
            const point = toBase(event);
            const dx = point.x - drag.startX;
            const dy = point.y - drag.startY;
            if (Math.abs(dx) + Math.abs(dy) > 2) {
              drag.moved = true;
              movedRef.current = true;
            }
            if (!drag.moved) return;
            setView((current) => ({ ...current, tx: drag.tx + dx, ty: drag.ty + dy }));
          }}
          onPointerUp={(event) => {
            if (dragRef.current?.id === event.pointerId) dragRef.current = null;
          }}
          onPointerCancel={() => { dragRef.current = null; }}
          onClickCapture={(event) => {
            if (movedRef.current) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          {road && <rect width={W} height={H} fill={view.scale >= 10 ? "#182631" : "#101620"} />}
          <defs>
            <pattern id="surveyGrid" width="64" height="64" patternUnits="userSpaceOnUse">
              <path d="M64 0H0V64" fill="none" stroke="#799bb7" opacity=".12" />
              <circle r="2" fill="#799bb7" opacity=".3" />
            </pattern>
            <linearGradient id="tripRouteGrad" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#ffd166" />
              <stop offset="55%" stopColor="#f6a43c" />
              <stop offset="100%" stopColor="#ef7d3a" />
            </linearGradient>
          </defs>
          {road && <rect width={W} height={H} fill="url(#surveyGrid)" />}
          <g transform={`translate(${view.tx} ${view.ty}) scale(${view.scale})`}>
            {(!road || view.scale < 10) && <path d={POLAND_PATH} style={road ? { fill: "#263c46", fillOpacity: .4, stroke: "#56717c" } : { fill: "color-mix(in srgb, currentColor 5%, transparent)", stroke: "color-mix(in srgb, currentColor 20%, transparent)" }} strokeWidth={1.2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
            {layers && view.scale > 10 && <>
              <path d={layers.rivers} fill="none" stroke="#377499" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
              <path d={layers.roads} fill="none" stroke="#41515e" strokeWidth={1.15} vectorEffect="non-scaling-stroke" />
            </>}
            {routePath && (
              <>
                <path d={routePath} fill="none" stroke="#f6a43c" strokeOpacity={0.16} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                <path d={routePath} fill="none" stroke={road ? "#ffb552" : "url(#tripRouteGrad)"} strokeWidth={road ? 3 : 2.4} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </>
            )}
          </g>
          {road && <g fill="#ccdae4" fontSize="14" fontWeight="500">
            <path d={`M22 432v6h${bar}v-6`} stroke="#ccdae4" fill="none" strokeWidth="2" />
            <text x="22" y="426">{km} км</text>
            <text x={W - 20} y="438" textAnchor="end">≈ {road.km} км · туда и обратно</text>
          </g>}
          {pins.map((pin, index) => {
            const sx = view.tx + pin.x * view.scale;
            const sy = view.ty + pin.y * view.scale;
            if (sx < -40 || sx > W + 40 || sy < -40 || sy > H + 40) return null;
            const close = (other: Pin) => Math.hypot(pin.x - other.x, pin.y - other.y) * view.scale < 28;
            if (road && !showLabels && pins.slice(0, index).some(close)) return null;
            const group = road && !showLabels ? pins.filter(close) : [];
            const alignRight = sx > W - 190;
            const labelX = alignRight ? sx - 9 : sx + 9;
            const anchor = alignRight ? "end" : "start";
            const sub = pin.dates.join(" · ");

            const label = pin.name.replace(/^Hotel & Spa /, "").replaceAll('"', "");
            const width = Math.min(290, Math.max(130, label.length * 9, sub.length * 8) + 32);
            const left = sx + width + 30 > W;
            const lx = left ? -width - 22 : 22;
            const ly = clamp(!pin.originLike && sy < H / 2 ? (left ? -83 : 22) : -29, 8 - sy, H - sy - 67);
            const labelY = [ly, -85, 24, 90, -150].find(offset => {
              const x = sx + lx, y = sy + offset;
              return y >= 5 && y <= H - 64 && !labels.some(box =>
                box.x < x + width + 6 && box.x + box.width + 6 > x && Math.abs(box.y - y) < 64);
            });
            const visible = road && (showLabels || pin.originLike) && labelY !== undefined;
            if (visible) labels.push({ x: sx + lx, y: sy + labelY, width });
            const body = road ? (
              <g transform={`translate(${sx} ${sy})`}>
                <circle r="19" fill="#ffb552" opacity=".19" />
                <circle r="12" fill="#ffbc62" stroke="#101620" strokeWidth="3" />
                <text textAnchor="middle" y="5" fill="#111923" fontSize="14" fontWeight="750">{index + 1}</text>
                {visible && <g transform={`translate(${lx} ${labelY})`}>
                  <rect width={width} height="58" rx="12" fill="#101720" fillOpacity=".97" stroke="#536271" />
                  <text x="15" y="24" fill="#f3f6fa" fontWeight="600" fontSize="16">{label.length > 27 ? label.slice(0, 26) + "…" : label}</text>
                  <text x="15" y="44" fill="#b9c9d6" fontSize="14">{sub}</text>
                </g>}
              </g>
            ) : (
              <>
                <circle cx={sx} cy={sy} r={showLabels ? 8 : 5} fill="#f6a43c" opacity={0.22} />
                <circle cx={sx} cy={sy} r={showLabels ? 4 : 3.2} fill="#fff" stroke="#12141a" strokeWidth={1.4} />
                {showLabels && (
                  <>
                    <text x={labelX} y={sy - 1} textAnchor={anchor} fontSize={12.5} fontWeight={600} fill="currentColor" className="pointer-events-none">
                      {pin.name.length > 28 ? `${pin.name.slice(0, 27)}…` : pin.name}
                    </text>
                    {sub && (
                      <text x={labelX} y={sy + 12} textAnchor={anchor} fontSize={10.5} fill="currentColor" opacity={0.55} className="pointer-events-none">
                        {sub}
                      </text>
                    )}
                  </>
                )}
              </>
            );
            if (group.length > 1) return (
              <g key={pin.key} className="cursor-pointer" onClick={() => setView(initial)}>
                <title>Приблизить остановки</title>
                <circle cx={sx} cy={sy} r={13} fill="#ffbc62" stroke="#101620" strokeWidth="3" />
                <text x={sx} y={sy + 5} textAnchor="middle" fill="#101620" fontSize="14" fontWeight="700">{group.length}</text>
              </g>
            );
            return pin.url ? (
              <a key={pin.key} href={pin.url} target="_blank" rel="noreferrer" className="cursor-pointer">
                <title>{`${pin.name} — открыть в Google Maps`}</title>
                <circle cx={sx} cy={sy} r={14} fill="transparent" />
                {body}
              </a>
            ) : (
              <g key={pin.key}>{body}</g>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute right-2 top-2 flex gap-1">
          <button type="button" onClick={() => setView((current) => zoomAt(current, W / 2, H / 2, 1.4))} className="pointer-events-auto size-7 rounded-md border border-border bg-background/85 text-sm text-muted-foreground backdrop-blur hover:bg-accent hover:text-foreground" aria-label="Приблизить">+</button>
          <button type="button" onClick={() => setView((current) => zoomAt(current, W / 2, H / 2, 1 / 1.4))} className="pointer-events-auto size-7 rounded-md border border-border bg-background/85 text-sm text-muted-foreground backdrop-blur hover:bg-accent hover:text-foreground" aria-label="Отдалить">−</button>
          <button type="button" onClick={() => setView({ scale: 1, tx: 0, ty: 0 })} className="pointer-events-auto rounded-md border border-border bg-background/85 px-2 text-xs text-muted-foreground backdrop-blur hover:bg-accent hover:text-foreground">Вся Польша</button>
          <button type="button" onClick={() => setView(initial)} className="pointer-events-auto rounded-md border border-border bg-background/85 px-2 text-xs text-muted-foreground backdrop-blur hover:bg-accent hover:text-foreground">К месту</button>
        </div>
      </div>
      {road && <div className="mt-1 text-right text-xs text-muted-foreground">
        OSRM · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      </div>}
      <div className="mt-3 flex flex-wrap gap-2">
        {pins.map((pin) => {
          const sub = pin.dates.join(" · ");
          const content = (
            <>
              <span className="flex items-center gap-2 text-sm font-medium">
                <span className="size-2 rounded-full bg-amber-400" />
                {pin.name}
              </span>
              {sub && <span className="mt-0.5 block text-xs text-muted-foreground">{sub}</span>}
            </>
          );
          return pin.url ? (
            <a key={pin.key} href={pin.url} target="_blank" rel="noreferrer" className="rounded-lg border border-border bg-card px-3 py-1.5 transition-colors hover:border-amber-400/60">
              {content}
            </a>
          ) : (
            <span key={pin.key} className="rounded-lg border border-border bg-card px-3 py-1.5">{content}</span>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Колесо — масштаб, перетаскивание — сдвиг. Нажми на точку, чтобы открыть Google Карты.</p>
    </div>
  );
}

function SimpleRoute({ stops }: { stops: RouteStop[] }) {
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

export function TripRoute({ stops, road }: MapProps) {
  if (stops.length === 0) {
    return <p className="text-sm text-muted-foreground">Маршрут появится, когда в поездке будут места.</p>;
  }
  if (stops.every((stop) => coordsFromUrl(stop.url) !== null)) return <TripMap key={road ? "road" : "plan"} stops={stops} road={road} />;
  return <SimpleRoute stops={stops} />;
}
