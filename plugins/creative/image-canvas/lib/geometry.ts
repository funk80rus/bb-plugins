// Pure canvas math, shared by the board and its tests.

export interface View {
  x: number;
  y: number;
  zoom: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 4;

export const clampZoom = (zoom: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** Screen point (relative to the board) → canvas point. */
export function toWorld(view: View, sx: number, sy: number) {
  return { x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom };
}

/** Zoom to `zoom`, keeping the canvas point under (sx, sy) in place. */
export function zoomAt(view: View, sx: number, sy: number, zoom: number): View {
  const next = clampZoom(zoom);
  const world = toWorld(view, sx, sy);
  return { zoom: next, x: sx - world.x * next, y: sy - world.y * next };
}

export function bounds(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** The view that shows `area` whole and centered in a width×height board. */
export function fitView(
  area: Rect,
  width: number,
  height: number,
  maxZoom = 1,
): View {
  const padX = Math.min(48, Math.max(16, width * 0.06));
  const padY = Math.min(84, Math.max(56, height * 0.12));
  const zoom = clampZoom(
    Math.min(
      (width - padX * 2) / Math.max(area.w, 1),
      (height - padY * 2) / Math.max(area.h, 1),
      maxZoom,
    ),
  );
  return {
    zoom,
    x: width / 2 - (area.x + area.w / 2) * zoom,
    y: height / 2 - (area.y + area.h / 2) * zoom,
  };
}

export function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Whether `area` is fully inside what a width×height board shows. */
export function isVisible(view: View, area: Rect, width: number, height: number) {
  const left = area.x * view.zoom + view.x;
  const top = area.y * view.zoom + view.y;
  return (
    left >= 0 &&
    top >= 0 &&
    left + area.w * view.zoom <= width &&
    top + area.h * view.zoom <= height
  );
}

/** A link from the right side of `from` to the left side of `to`. */
export function edgePath(from: Rect, to: Rect) {
  const x1 = from.x + from.w;
  const y1 = from.y + from.h / 2;
  const x2 = to.x;
  const y2 = to.y + to.h / 2;
  const bend = Math.max(48, Math.abs(x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}
