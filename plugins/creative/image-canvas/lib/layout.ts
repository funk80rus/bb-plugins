// Where a new image goes on the canvas: to the right of its source images, so
// that edits read as a chain left to right and variations stack as branches.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const NODE_WIDTH = 256;
const GAP_X = 96;
const GAP_Y = 40;
const ROW_GAP = 120;

/** A node's height on the canvas for its display width and pixel size. */
export function nodeHeight(
  w: number,
  width: number | null,
  height: number | null,
): number {
  return width && height ? Math.round((w * height) / width) : w;
}

function overlaps(a: Box, b: Box) {
  return (
    a.x < b.x + b.w + GAP_Y / 2 &&
    b.x < a.x + a.w + GAP_Y / 2 &&
    a.y < b.y + b.h + GAP_Y / 2 &&
    b.y < a.y + a.h + GAP_Y / 2
  );
}

/**
 * The top-left corner for a node of size w×h. With parents it goes to their
 * right, moving down past whatever is already there; without parents it
 * starts a new row under everything on the canvas.
 */
export function placeNode(
  size: { w: number; h: number },
  parents: Box[],
  others: Box[],
): { x: number; y: number } {
  if (parents.length === 0) {
    if (others.length === 0) return { x: 0, y: 0 };
    const left = Math.min(...others.map((box) => box.x));
    const bottom = Math.max(...others.map((box) => box.y + box.h));
    return { x: left, y: bottom + ROW_GAP };
  }
  const x = Math.max(...parents.map((box) => box.x + box.w)) + GAP_X;
  let y = Math.round(
    parents.reduce((sum, box) => sum + box.y, 0) / parents.length,
  );
  for (let tries = 0; tries < 500; tries += 1) {
    const candidate = { x, y, ...size };
    const hit = others.find((box) => overlaps(candidate, box));
    if (!hit) return { x, y };
    y = hit.y + hit.h + GAP_Y;
  }
  return { x, y };
}
