// The canvases: image nodes, the links between them, and what is selected.
// Every thread has its own canvas (keyed by thread id); the New thread screen
// uses the "draft" canvas. Kept in the plugin's SQLite database; the image
// bytes are copied into the plugin's directory (named by content hash, so two
// canvases holding the same picture share one file).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { imageInfo } from "./image-info";
import { NODE_WIDTH, nodeHeight, placeNode, type Box } from "./layout";

export type Origin = "generated" | "agent" | "user";

/** The canvas of the New thread screen, before a thread exists. */
export const DRAFT_CANVAS = "draft";

export interface CanvasNode {
  id: number;
  canvas: string;
  sha256: string;
  file: string;
  mime: string;
  width: number | null;
  height: number | null;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string | null;
  prompt: string | null;
  sourcePath: string | null;
  threadId: string | null;
  turnId: string | null;
  origin: Origin;
  createdAt: number;
}

export interface Edge {
  from: number;
  to: number;
}

/** What an agent declared the next generations of a turn are made from. */
export interface SourceDeclaration {
  parents: number[];
  turnId: string | null;
  seq: number;
}

interface NodeRow {
  id: number;
  canvas: string;
  sha256: string;
  file: string;
  mime: string;
  width: number | null;
  height: number | null;
  x: number;
  y: number;
  w: number;
  title: string | null;
  prompt: string | null;
  source_path: string | null;
  thread_id: string | null;
  turn_id: string | null;
  origin: Origin;
  created_at: number;
}

export interface NewImage {
  bytes: Uint8Array;
  title?: string | null;
  prompt?: string | null;
  sourcePath?: string | null;
  threadId?: string | null;
  turnId?: string | null;
  origin: Origin;
  /** Where to put it; placed next to its parents when left out. */
  position?: { x: number; y: number };
}

export const MIGRATIONS = [
  `CREATE TABLE nodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256 TEXT NOT NULL UNIQUE,
    file TEXT NOT NULL,
    mime TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    x REAL NOT NULL,
    y REAL NOT NULL,
    w REAL NOT NULL,
    title TEXT,
    prompt TEXT,
    source_path TEXT,
    thread_id TEXT,
    turn_id TEXT,
    origin TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX nodes_thread ON nodes (thread_id, id)`,
  `CREATE TABLE edges (
    from_id INTEGER NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    PRIMARY KEY (from_id, to_id)
  )`,
  `CREATE TABLE selection (
    node_id INTEGER PRIMARY KEY REFERENCES nodes (id) ON DELETE CASCADE
  )`,
  // `bb canvas source`: the agent's own statement of what the next images of a
  // turn are made from. `seq` is the thread's event sequence when it was said.
  `CREATE TABLE sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    canvas TEXT NOT NULL,
    turn_id TEXT,
    seq INTEGER NOT NULL,
    parents TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX sources_canvas ON sources (canvas, seq)`,
];

/**
 * Moves the database from one shared canvas to a canvas per thread: adds the
 * `canvas` column and lets the same picture sit on several canvases. SQLite
 * cannot drop a UNIQUE constraint, so the table is rebuilt with foreign keys
 * off (the documented procedure), which keeps every link and selection.
 * Links that crossed threads are dropped, since each canvas stands alone now.
 */
export function upgradeToCanvases(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info(nodes)").all() as { name: string }[];
  if (columns.some((column) => column.name === "canvas")) return;
  db.pragma("foreign_keys = OFF");
  try {
    db.transaction(() => {
      const seq = db
        .prepare("SELECT seq FROM sqlite_sequence WHERE name = 'nodes'")
        .get() as { seq: number } | undefined;
      db.exec(`
        CREATE TABLE nodes_next (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          canvas TEXT NOT NULL,
          sha256 TEXT NOT NULL,
          file TEXT NOT NULL,
          mime TEXT NOT NULL,
          width INTEGER,
          height INTEGER,
          x REAL NOT NULL,
          y REAL NOT NULL,
          w REAL NOT NULL,
          title TEXT,
          prompt TEXT,
          source_path TEXT,
          thread_id TEXT,
          turn_id TEXT,
          origin TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        INSERT INTO nodes_next (id, canvas, sha256, file, mime, width, height, x, y, w, title, prompt, source_path, thread_id, turn_id, origin, created_at)
          SELECT id, COALESCE(thread_id, '${DRAFT_CANVAS}'), sha256, file, mime, width, height, x, y, w, title, prompt, source_path, thread_id, turn_id, origin, created_at FROM nodes;
        DROP TABLE nodes;
        ALTER TABLE nodes_next RENAME TO nodes;
        CREATE INDEX nodes_thread ON nodes (thread_id, id);
        CREATE INDEX nodes_canvas ON nodes (canvas, id);
        CREATE UNIQUE INDEX nodes_canvas_sha ON nodes (canvas, sha256);
        DELETE FROM edges WHERE
          (SELECT canvas FROM nodes WHERE id = edges.from_id) IS NOT
          (SELECT canvas FROM nodes WHERE id = edges.to_id);
      `);
      if (seq)
        db.prepare("UPDATE sqlite_sequence SET seq = max(seq, ?) WHERE name = 'nodes'").run(
          seq.seq,
        );
      const broken = db.prepare("PRAGMA foreign_key_check").all();
      if (broken.length) throw new Error(`Canvas upgrade left ${broken.length} broken links`);
    })();
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

function toNode(row: NodeRow): CanvasNode {
  return {
    id: row.id,
    canvas: row.canvas,
    sha256: row.sha256,
    file: row.file,
    mime: row.mime,
    width: row.width,
    height: row.height,
    x: row.x,
    y: row.y,
    w: row.w,
    h: nodeHeight(row.w, row.width, row.height),
    title: row.title,
    prompt: row.prompt,
    sourcePath: row.source_path,
    threadId: row.thread_id,
    turnId: row.turn_id,
    origin: row.origin,
    createdAt: row.created_at,
  };
}

export const sha256Of = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

export class CanvasStore {
  constructor(
    private readonly db: Database.Database,
    private readonly imagesDir: string,
  ) {
    db.pragma("foreign_keys = ON");
    mkdirSync(imagesDir, { recursive: true });
  }

  /** The stored copy of a node's image. */
  filePath(node: Pick<CanvasNode, "file">): string {
    return join(this.imagesDir, node.file);
  }

  private rows(sql: string, ...args: unknown[]): CanvasNode[] {
    return (this.db.prepare(sql).all(...args) as NodeRow[]).map(toNode);
  }

  /** Every node of one canvas. */
  nodes(canvas: string): CanvasNode[] {
    return this.rows("SELECT * FROM nodes WHERE canvas = ? ORDER BY id", canvas);
  }

  nodesOfTurn(canvas: string, turnId: string): CanvasNode[] {
    return this.rows(
      "SELECT * FROM nodes WHERE canvas = ? AND turn_id = ? ORDER BY id ASC",
      canvas,
      turnId,
    );
  }

  parentsOf(id: number): number[] {
    return (
      this.db
        .prepare("SELECT from_id FROM edges WHERE to_id = ? ORDER BY from_id")
        .all(id) as { from_id: number }[]
    ).map((row) => row.from_id);
  }

  node(id: number): CanvasNode | null {
    const row = this.db.prepare("SELECT * FROM nodes WHERE id = ?").get(id) as
      | NodeRow
      | undefined;
    return row ? toNode(row) : null;
  }

  /** Links whose both ends are on this canvas. */
  edges(canvas: string): Edge[] {
    return this.db
      .prepare(
        `SELECT e.from_id AS 'from', e.to_id AS 'to'
         FROM edges e JOIN nodes n ON n.id = e.to_id
         WHERE n.canvas = ?`,
      )
      .all(canvas) as Edge[];
  }

  selection(canvas: string): number[] {
    return (
      this.db
        .prepare(
          `SELECT s.node_id FROM selection s JOIN nodes n ON n.id = s.node_id
           WHERE n.canvas = ? ORDER BY s.node_id`,
        )
        .all(canvas) as { node_id: number }[]
    ).map((row) => row.node_id);
  }

  /** Nodes from the most recent earlier turn of a canvas. */
  latestTurnNodes(canvas: string, exceptTurnId: string | null): CanvasNode[] {
    const latest = this.db
      .prepare(
        "SELECT id, turn_id FROM nodes WHERE canvas = ? AND origin != 'user' AND (turn_id IS NULL OR turn_id IS NOT ?) ORDER BY id DESC LIMIT 1",
      )
      .get(canvas, exceptTurnId) as { id: number; turn_id: string | null } | undefined;
    if (!latest) return [];
    if (!latest.turn_id) {
      const node = this.node(latest.id);
      return node ? [node] : [];
    }
    return this.nodesOfTurn(canvas, latest.turn_id);
  }

  latest(canvas: string): number | null {
    const row = this.db
      .prepare("SELECT id FROM nodes WHERE canvas = ? ORDER BY id DESC LIMIT 1")
      .get(canvas) as { id: number } | undefined;
    return row?.id ?? null;
  }

  /** A node of this canvas by its original path or the canvas's stored copy. */
  findByPath(canvas: string, path: string): CanvasNode | null {
    const [bySource] = this.rows(
      "SELECT * FROM nodes WHERE canvas = ? AND source_path = ? ORDER BY id DESC LIMIT 1",
      canvas,
      path,
    );
    if (bySource) return bySource;
    const prefix = this.imagesDir.endsWith("/") ? this.imagesDir : `${this.imagesDir}/`;
    if (!path.startsWith(prefix)) return null;
    const [byFile] = this.rows(
      "SELECT * FROM nodes WHERE canvas = ? AND file = ? ORDER BY id DESC LIMIT 1",
      canvas,
      path.slice(prefix.length),
    );
    return byFile ?? null;
  }

  findBySha256(canvas: string, sha256: string): CanvasNode | null {
    const [row] = this.rows(
      "SELECT * FROM nodes WHERE canvas = ? AND sha256 = ? LIMIT 1",
      canvas,
      sha256,
    );
    return row ?? null;
  }

  /** Ids on this canvas, in the given order, without repeats. */
  existing(canvas: string, ids: readonly number[]): number[] {
    const known = new Set(this.nodes(canvas).map((node) => node.id));
    return [...new Set(ids)].filter((id) => known.has(id));
  }

  /**
   * Adds images to a canvas as children of `parents`. An image already on
   * that canvas (same bytes) is not added twice: it gets the links and is
   * returned as is.
   */
  add(
    canvas: string,
    images: NewImage[],
    parents: readonly number[],
  ): { node: CanvasNode; created: boolean }[] {
    const parentIds = this.existing(canvas, parents);
    const insert = this.db.prepare(
      `INSERT INTO nodes (canvas, sha256, file, mime, width, height, x, y, w, title, prompt, source_path, thread_id, turn_id, origin, created_at)
       VALUES (@canvas, @sha256, @file, @mime, @width, @height, @x, @y, @w, @title, @prompt, @source_path, @thread_id, @turn_id, @origin, @created_at)`,
    );
    const link = this.db.prepare(
      "INSERT OR IGNORE INTO edges (from_id, to_id) VALUES (?, ?)",
    );

    return this.db.transaction(() => {
      const results: { node: CanvasNode; created: boolean }[] = [];
      for (const image of images) {
        const info = imageInfo(image.bytes);
        if (!info) throw new Error("Not a PNG, JPEG, WebP, GIF or SVG image");
        const sha256 = sha256Of(image.bytes);
        const known = this.findBySha256(canvas, sha256);
        if (known) {
          for (const parent of parentIds)
            if (parent !== known.id) link.run(parent, known.id);
          results.push({ node: known, created: false });
          continue;
        }
        const file = `${sha256}.${info.ext}`;
        const path = join(this.imagesDir, file);
        if (!existsSync(path)) writeFileSync(path, image.bytes);

        const w = NODE_WIDTH;
        const h = nodeHeight(w, info.width, info.height);
        const all = this.nodes(canvas);
        const parentBoxes: Box[] = all.filter((node) => parentIds.includes(node.id));
        const spot = image.position ?? placeNode({ w, h }, parentBoxes, all);
        const { lastInsertRowid } = insert.run({
          canvas,
          sha256,
          file,
          mime: info.mime,
          width: info.width,
          height: info.height,
          x: spot.x,
          y: spot.y,
          w,
          title: image.title?.trim() || null,
          prompt: image.prompt?.trim() || null,
          source_path: image.sourcePath ?? null,
          thread_id: image.threadId ?? null,
          turn_id: image.turnId ?? null,
          origin: image.origin,
          created_at: Date.now(),
        });
        const id = Number(lastInsertRowid);
        for (const parent of parentIds) link.run(parent, id);
        results.push({ node: this.node(id)!, created: true });
      }
      return results;
    })();
  }

  move(canvas: string, moves: readonly { id: number; x: number; y: number }[]): void {
    const update = this.db.prepare(
      "UPDATE nodes SET x = ?, y = ? WHERE id = ? AND canvas = ?",
    );
    this.db.transaction(() => {
      for (const { id, x, y } of moves) update.run(x, y, id, canvas);
    })();
  }

  resize(canvas: string, id: number, w: number): void {
    this.db.prepare("UPDATE nodes SET w = ? WHERE id = ? AND canvas = ?").run(w, id, canvas);
  }

  setTitle(canvas: string, id: number, title: string | null): void {
    this.db
      .prepare("UPDATE nodes SET title = ? WHERE id = ? AND canvas = ?")
      .run(title?.trim() || null, id, canvas);
  }

  select(canvas: string, ids: readonly number[]): number[] {
    const valid = this.existing(canvas, ids);
    this.db.transaction(() => {
      this.db
        .prepare(
          "DELETE FROM selection WHERE node_id IN (SELECT id FROM nodes WHERE canvas = ?)",
        )
        .run(canvas);
      const insert = this.db.prepare("INSERT INTO selection (node_id) VALUES (?)");
      for (const id of valid) insert.run(id);
    })();
    return valid;
  }

  link(canvas: string, from: number, to: number): boolean {
    if (from === to || this.existing(canvas, [from, to]).length !== 2) return false;
    this.db
      .prepare("INSERT OR IGNORE INTO edges (from_id, to_id) VALUES (?, ?)")
      .run(from, to);
    return true;
  }

  unlink(canvas: string, from: number, to: number): boolean {
    if (this.existing(canvas, [from, to]).length !== 2) return false;
    return (
      this.db
        .prepare("DELETE FROM edges WHERE from_id = ? AND to_id = ?")
        .run(from, to).changes > 0
    );
  }

  /** Replaces the parents of `ids` (an empty list makes them roots). */
  reparent(canvas: string, ids: readonly number[], parents: readonly number[]): void {
    const targets = this.existing(canvas, ids);
    const sources = this.existing(canvas, parents);
    const clear = this.db.prepare("DELETE FROM edges WHERE to_id = ?");
    const link = this.db.prepare("INSERT OR IGNORE INTO edges (from_id, to_id) VALUES (?, ?)");
    this.db.transaction(() => {
      for (const id of targets) {
        clear.run(id);
        for (const parent of sources) if (parent !== id) link.run(parent, id);
      }
    })();
  }

  /** True when `ancestor` is `id` itself or one of its ancestors. */
  descendsFrom(id: number, ancestor: number): boolean {
    const seen = new Set<number>();
    const stack = [id];
    while (stack.length) {
      const current = stack.pop()!;
      if (current === ancestor) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      stack.push(...this.parentsOf(current));
    }
    return false;
  }

  /** Removes nodes and, when no canvas uses it any more, their stored image. */
  remove(canvas: string, ids: readonly number[]): number[] {
    const doomed = this.nodes(canvas).filter((node) => ids.includes(node.id));
    const del = this.db.prepare("DELETE FROM nodes WHERE id = ?");
    this.db.transaction(() => {
      for (const node of doomed) del.run(node.id);
    })();
    const stillUsed = this.db.prepare("SELECT 1 FROM nodes WHERE file = ? LIMIT 1");
    for (const node of doomed) {
      if (stillUsed.get(node.file)) continue;
      try {
        unlinkSync(this.filePath(node));
      } catch {
        // Already gone.
      }
    }
    return doomed.map((node) => node.id);
  }

  // ---- Declared sources (`bb canvas source`). ----

  declareSource(canvas: string, turnId: string | null, seq: number, parents: number[]): void {
    this.db
      .prepare(
        "INSERT INTO sources (canvas, turn_id, seq, parents, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(canvas, turnId, seq, JSON.stringify(parents), Date.now());
  }

  /**
   * The latest source declared on this canvas before event `seq` of the same
   * turn. One declaration covers every image after it until the next one; it
   * does not carry over into another turn.
   */
  sourceBefore(canvas: string, turnId: string | null, seq: number): SourceDeclaration | null {
    const row = this.db
      .prepare(
        `SELECT turn_id, seq, parents FROM sources
         WHERE canvas = ? AND seq < ? AND (? IS NULL OR turn_id IS NULL OR turn_id = ?)
         ORDER BY seq DESC, id DESC LIMIT 1`,
      )
      .get(canvas, seq, turnId, turnId) as
      | { turn_id: string | null; seq: number; parents: string }
      | undefined;
    if (!row) return null;
    let parents: number[] = [];
    try {
      const parsed: unknown = JSON.parse(row.parents);
      if (Array.isArray(parsed)) parents = parsed.filter(Number.isInteger);
    } catch {
      parents = [];
    }
    return { parents, turnId: row.turn_id, seq: row.seq };
  }

  forgetCanvas(canvas: string): void {
    this.db.prepare("DELETE FROM sources WHERE canvas = ?").run(canvas);
  }
}
