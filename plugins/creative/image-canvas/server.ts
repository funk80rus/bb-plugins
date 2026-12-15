// Image Canvas backend: a canvas of images per thread (the New thread screen
// has a "draft" one). Images a thread generates land on its canvas by
// themselves, linked to what the agent declared they were made from; agents
// read and change it with `bb canvas`; the Canvas tab draws it and sends the
// user's moves and selection back.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  PluginCliError,
  cliCommand,
  defineCli,
  defineRpcContract,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  DRAFT_CANVAS,
  MIGRATIONS,
  CanvasStore,
  sha256Of,
  upgradeToCanvases,
  type CanvasNode,
  type NewImage,
} from "./lib/store";

const CHANGED = "canvas-changed";
const THREAD_IMAGES_CHANGED = "thread-images-changed";
const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
const FILE_NAME = /^[a-f0-9]{64}\.(png|jpg|webp|gif|svg)$/;

const id = z.number().int().positive();
/** A thread id, or "draft" for the New thread screen. */
const canvas = z.string().min(1).max(200);
const nodeSchema = z.object({
  id,
  src: z.string(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  title: z.string().nullable(),
  prompt: z.string().nullable(),
  threadId: z.string().nullable(),
  origin: z.enum(["generated", "agent", "user"]),
  createdAt: z.number(),
});
export type NodeDto = z.infer<typeof nodeSchema>;

const threadImageSchema = nodeSchema.extend({
  turnId: z.string().nullable(),
  mime: z.string(),
  fileName: z.string(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  attachmentPath: z.string().nullable(),
  attachmentHostId: z.string().nullable(),
  imageSeq: z.number().int().positive().nullable(),
  targetMessageId: z.string().nullable(),
  targetMessageSeqMin: z.number().int().positive().nullable(),
  targetMessageSeqMax: z.number().int().positive().nullable(),
});
export type ThreadImageDto = z.infer<typeof threadImageSchema>;

const preparedAttachmentSchema = z.object({
  type: z.enum(["localFile", "localImage"]),
  path: z.string(),
  name: z.string(),
  mimeType: z.string().optional(),
  sizeBytes: z.number().int().nonnegative(),
  sourceProjectId: z.string().optional(),
});

export const rpcContract = defineRpcContract({
  state: {
    input: z.object({ canvas }),
    output: z.object({
      nodes: z.array(nodeSchema),
      edges: z.array(z.object({ from: id, to: id })),
      selection: z.array(id),
    }),
  },
  threadImages: {
    input: z.object({ threadId: z.string().min(1) }),
    output: z.object({
      images: z.array(threadImageSchema),
    }),
  },
  prepareAttachment: {
    input: z.object({
      nodeId: id,
      threadId: z.string().min(1),
    }),
    output: preparedAttachmentSchema,
  },
  move: {
    input: z.object({
      canvas,
      moves: z
        .array(z.object({ id, x: z.number().finite(), y: z.number().finite() }))
        .max(2000),
    }),
    output: z.null(),
  },
  resize: {
    input: z.object({ canvas, id, w: z.number().min(48).max(4096) }),
    output: z.null(),
  },
  rename: {
    input: z.object({ canvas, id, title: z.string().max(200) }),
    output: z.null(),
  },
  select: {
    input: z.object({ canvas, ids: z.array(id).max(5000) }),
    output: z.null(),
  },
  link: { input: z.object({ canvas, from: id, to: id }), output: z.null() },
  unlink: { input: z.object({ canvas, from: id, to: id }), output: z.null() },
  remove: { input: z.object({ canvas, ids: z.array(id).max(5000) }), output: z.null() },
  upload: {
    input: z.object({
      canvas,
      name: z.string().max(300),
      data: z.string().max(Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 8),
      x: z.number().finite(),
      y: z.number().finite(),
    }),
    output: z.object({ id }),
  },
});

const INSTRUCTIONS = [
  "Image Canvas: every thread has its own image canvas (the Canvas tab in the right panel), a tree where a link means one image was made from another.",
  "Images made by built-in image generation appear on it by themselves.",
  "Before each image generation or edit, decide which canvas image it is made from and declare it first: `bb canvas source <id or file>` (several ids when combining images, `--root` for a new image unrelated to the earlier ones).",
  "A declaration covers every generation after it in the turn until the next one, so variations of one image share one declaration;",
  "to build on an image you just made (for example the variation you picked), run `bb canvas list` to find its id and declare that id before the next generation.",
  "If a link came out wrong, fix it with `bb canvas reparent <id> --parent <id>`.",
  "After you make an image any other way (a script, an API, a download), add it: `bb canvas add <file> --parent <id>`, every variation in one command.",
  'When the user refers to images on the canvas, to selected images, or to "this/these" images, run `bb canvas selection` first and use those files as the inputs.',
  "The image-canvas skill has the details.",
].join(" ");

function parseIds(values: readonly string[]): number[] {
  return values
    .flatMap((value) => value.split(","))
    .map((value) => value.trim().replace(/^#/, ""))
    .filter(Boolean)
    .map((value) => {
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed <= 0)
        throw new PluginCliError(`"${value}" is not a node id`, {
          code: "invalid_id",
          hint: "Node ids are numbers like 12 or #12; run `bb canvas list`.",
        });
      return parsed;
    });
}

type GeneratedItem = {
  id?: string;
  path: string | null;
  result?: string;
  prompt: string | null;
};

export default async function plugin(bb: BbPluginApi) {
  bb.settings.define({
    showInChat: {
      type: "boolean",
      label: "Show generated images inline in agent replies",
      // Off by default so turning it on registers a toggle in My BB → Interface → Plugins.
      default: false,
    },
  });

  const db = bb.storage.database();
  bb.storage.migrate(db, MIGRATIONS);
  upgradeToCanvases(db);
  const store = new CanvasStore(
    db,
    join(bb.storage.experimental_directory(), "images"),
  );

  let installedAt = await bb.storage.kv.get<number>("installedAt");
  if (installedAt == null) {
    installedAt = Date.now();
    await bb.storage.kv.set("installedAt", installedAt);
  }
  const since = installedAt;

  /** A canvas's thread, or null for the draft canvas. */
  const threadOf = (canvasId: string) => (canvasId === DRAFT_CANVAS ? null : canvasId);

  const changed = (canvasId: string) => {
    bb.realtime.publish(CHANGED, { canvas: canvasId });
    const threadId = threadOf(canvasId);
    if (threadId) bb.realtime.publish(THREAD_IMAGES_CHANGED, { threadId });
    void bb.sdk.plugins
      .callRpc({
        pluginId: "my-chat",
        method: "canvasNotify",
        input: { canvas: canvasId },
        outputSchema: z.null(),
      })
      .catch(() => undefined);
  };

  async function latestTurnId(threadId: string | null): Promise<string | null> {
    if (!threadId) return null;
    try {
      const rows = await bb.sdk.threads.events.list({
        threadId,
        types: ["turn/started"],
        order: "desc",
        limit: 1,
      });
      const first = rows[0];
      return first && first.scope.kind === "turn" ? first.scope.turnId : null;
    } catch {
      return null;
    }
  }

  /** The thread's newest small event, to order a declaration among its items. */
  async function latestItemSeq(threadId: string): Promise<number> {
    try {
      const rows = await bb.sdk.threads.events.list({
        threadId,
        types: ["item/started"],
        order: "desc",
        limit: 1,
      });
      return rows[0]?.seq ?? 0;
    } catch {
      return 0;
    }
  }

  const toDto = (node: CanvasNode): NodeDto => ({
    id: node.id,
    src: `/api/v1/plugins/${bb.pluginId}/http/image?file=${node.file}`,
    x: node.x,
    y: node.y,
    w: node.w,
    h: node.h,
    width: node.width,
    height: node.height,
    title: node.title,
    prompt: node.prompt,
    threadId: node.threadId,
    origin: node.origin,
    createdAt: node.createdAt,
  });

  /** The machine a thread runs on, so its files are read from the right disk. */
  async function threadHost(threadId: string | null | undefined) {
    if (!threadId) return undefined;
    try {
      const thread = await bb.sdk.threads.get({ threadId });
      if (!thread.environmentId) return undefined;
      const environment = await bb.sdk.environments.get({
        environmentId: thread.environmentId,
      });
      return environment.hostId ?? undefined;
    } catch {
      return undefined;
    }
  }

  async function readImage(path: string, hostId: string | undefined) {
    const file = await bb.sdk.files.read({ path, ...(hostId && { hostId }) });
    if (!("content" in file)) throw new Error(`Could not read ${path}`);
    return file.contentEncoding === "base64"
      ? Buffer.from(file.content, "base64")
      : Buffer.from(file.content, "utf8");
  }

  // ---- Images that agents generate land on their thread's canvas. ----

  // "manual" when the user picked the selection, "auto" when it is just the
  // newest results. Only a manual selection says what the next image comes from.
  type SelectionSource = "manual" | "auto";
  const selectionSources = new Map<string, SelectionSource>();
  async function selectionSourceOf(canvasId: string): Promise<SelectionSource> {
    const cached = selectionSources.get(canvasId);
    if (cached) return cached;
    const stored =
      (await bb.storage.kv.get<SelectionSource>(`selectionSource:${canvasId}`)) ?? "auto";
    selectionSources.set(canvasId, stored);
    return stored;
  }
  const setSelectionSource = (canvasId: string, next: SelectionSource) => {
    selectionSources.set(canvasId, next);
    void bb.storage.kv.set(`selectionSource:${canvasId}`, next).catch(() => undefined);
  };

  function isPayloadTooLarge(error: unknown): boolean {
    if (
      error &&
      typeof error === "object" &&
      "status" in error &&
      (error as { status?: unknown }).status === 413
    ) {
      return true;
    }
    const msg = error instanceof Error ? error.message : String(error);
    return (
      msg.includes("413") ||
      msg.toLowerCase().includes("exceeds the") ||
      msg.toLowerCase().includes("payload too large")
    );
  }

  /**
   * Reads thread events without tripping bb's 8 MiB response cap when several
   * imageGeneration items (~3–4 MB base64 each) sit in the same page.
   */
  async function listEventsAdaptive(
    args: Parameters<typeof bb.sdk.threads.events.list>[0],
    initialLimit = 10,
  ) {
    let limit = Math.max(1, Math.min(100, initialLimit));
    for (;;) {
      try {
        return await bb.sdk.threads.events.list({ ...args, limit });
      } catch (error) {
        if (isPayloadTooLarge(error) && limit > 1) {
          limit = limit > 8 ? 8 : limit > 4 ? 4 : limit > 2 ? 2 : 1;
          continue;
        }
        throw error;
      }
    }
  }

  /**
   * The node of `canvasId` holding the picture at `path`. A picture that is on
   * another canvas, or on none, is brought onto this one as a new root when
   * `bringIn` is set, so a chain can start from it.
   */
  async function nodeForPath(
    canvasId: string,
    path: string,
    hostId: string | undefined,
    bringIn: false | { turnId: string | null; origin: "agent" | "user" },
    readBytes: () => Promise<Buffer> = () => readImage(path, hostId),
  ): Promise<number | null> {
    const direct = store.findByPath(canvasId, path);
    if (direct) return direct.id;
    let bytes: Buffer;
    try {
      bytes = await readBytes();
    } catch {
      return null;
    }
    const known = store.findBySha256(canvasId, sha256Of(bytes));
    if (known) return known.id;
    if (!bringIn) return null;
    try {
      const [added] = store.add(
        canvasId,
        [
          {
            bytes,
            sourcePath: path,
            threadId: threadOf(canvasId),
            turnId: bringIn.turnId,
            origin: bringIn.origin,
          },
        ],
        [],
      );
      return added?.node.id ?? null;
    } catch {
      return null;
    }
  }

  function tokenizeWords(text: string): Set<string> {
    const out = new Set<string>();
    for (const raw of text.toLowerCase().match(/[a-zа-яё0-9]{3,}/gi) ?? []) {
      const word = raw.toLowerCase();
      out.add(word);
      if (word.length >= 5) out.add(word.slice(0, 5));
    }
    return out;
  }

  /**
   * Among sibling images, the one whose distinguishing words (those not shared
   * by every sibling) the new prompt mentions most; null when it is unclear.
   */
  function disambiguateSiblingsByPrompt(
    siblings: CanvasNode[],
    queryText: string,
  ): number | null {
    if (siblings.length <= 1 || !queryText.trim()) return null;
    const siblingTokens = siblings.map((node) =>
      tokenizeWords(`${node.title ?? ""} ${node.prompt ?? ""}`),
    );
    const common = new Set<string>();
    for (const token of siblingTokens[0]!) {
      if (siblingTokens.every((set) => set.has(token))) common.add(token);
    }
    const queryTokens = tokenizeWords(queryText);
    const scores = siblingTokens.map((tokens) => {
      let score = 0;
      for (const token of tokens) {
        if (common.has(token)) continue;
        if (queryTokens.has(token)) score += 1;
      }
      return score;
    });
    const maxScore = Math.max(...scores);
    if (maxScore <= 0) return null;
    const winners = siblings.filter((_, idx) => scores[idx] === maxScore);
    return winners.length === 1 ? winners[0]!.id : null;
  }

  const sameSet = (a: readonly number[], b: readonly number[]) =>
    a.length === b.length && a.every((value) => b.includes(value));

  /**
   * What a generated image was made from, most trusted first:
   * 1. The source the agent declared with `bb canvas source` before it, in this turn.
   * 2. Images the agent opened (`imageView`) before it in this turn.
   * 3. Images the user attached to this turn's message (brought over from
   *    another canvas when needed).
   * 4. What the user selected on this canvas.
   * 5. Earlier images of this turn: when several variations of one source
   *    exist and the new prompt names one of them, that variation; otherwise
   *    the same source as the turn's first image.
   * 6. The previous turn's images (picking among variations by the prompt).
   * Nothing found: a new root.
   */
  async function resolveGenerationParents(opts: {
    threadId: string;
    turnId: string | null;
    itemId: string | null;
    itemSeq: number;
    itemPrompt: string | null;
    hostId: string | undefined;
  }): Promise<number[]> {
    const { threadId, turnId, itemId, itemSeq, itemPrompt, hostId } = opts;
    const canvasId = threadId;

    // The generation's own start, and the images viewed before it.
    let startedSeq = itemSeq;
    const recentViewPaths: string[] = [];
    const turnViewPaths: string[] = [];
    try {
      const startedRows = await listEventsAdaptive(
        {
          threadId,
          types: ["item/started"],
          order: "desc",
          beforeSeq: itemSeq,
        },
        60,
      );
      let passedThisGenStart = false;
      let hitPreviousGen = false;
      for (const row of startedRows) {
        if (row.type !== "item/started") continue;
        const rowTurnId = row.scope.kind === "turn" ? row.scope.turnId : null;
        if (turnId && rowTurnId !== turnId) {
          if (passedThisGenStart || turnViewPaths.length > 0) break;
          continue;
        }
        const it = row.data.item;
        if (it.type === "imageGeneration") {
          if (itemId ? it.id === itemId : !passedThisGenStart) {
            passedThisGenStart = true;
            startedSeq = row.seq;
          } else if (passedThisGenStart) {
            hitPreviousGen = true;
          }
        } else if (
          passedThisGenStart &&
          it.type === "imageView" &&
          typeof it.path === "string" &&
          it.path
        ) {
          turnViewPaths.push(it.path);
          if (!hitPreviousGen) recentViewPaths.push(it.path);
        }
      }
    } catch {
      // Fall back to the other signals below.
    }

    // 1. The agent's own declaration.
    const declared = store.sourceBefore(canvasId, turnId, startedSeq);
    if (declared) return store.existing(canvasId, declared.parents);

    // 2. Images viewed right before this generation, then anywhere in the turn.
    const resolveViewPaths = async (paths: string[]): Promise<number[]> => {
      const ids: number[] = [];
      for (const p of [...new Set([...paths].reverse())]) {
        const matched = await nodeForPath(canvasId, p, hostId, false);
        if (matched !== null && !ids.includes(matched)) ids.push(matched);
      }
      return ids;
    };
    const recentViewed = await resolveViewPaths(recentViewPaths);
    if (recentViewed.length > 0) return recentViewed;
    const turnViewed = await resolveViewPaths(turnViewPaths);
    if (turnViewed.length > 0) return turnViewed;

    // 3. Images attached to the user's message.
    let userPromptText = "";
    try {
      const reqRows = await listEventsAdaptive(
        {
          threadId,
          types: ["client/turn/requested"],
          order: "desc",
          beforeSeq: itemSeq,
        },
        1,
      );
      const req = reqRows[0];
      if (req && req.type === "client/turn/requested" && Array.isArray(req.data.input)) {
        const attachedIds: number[] = [];
        let projectId: string | null = null;
        for (const part of req.data.input) {
          if (part.type === "text" && typeof part.text === "string") {
            userPromptText += ` ${part.text}`;
          } else if (part.type === "localImage" && typeof part.path === "string") {
            const bringIn = { turnId, origin: "user" as const };
            let matched = await nodeForPath(canvasId, part.path, hostId, false);
            if (matched === null) {
              // Attachments live in the project's store, not on the host disk.
              matched = await nodeForPath(canvasId, part.path, hostId, bringIn, async () => {
                projectId ??=
                  part.sourceProjectId ??
                  (await bb.sdk.threads.get({ threadId })).projectId ??
                  null;
                if (!projectId) throw new Error("No project");
                const file = await bb.sdk.projects.attachments.read({
                  projectId,
                  path: part.path,
                });
                return Buffer.from(file.bytes);
              });
            }
            if (matched === null)
              matched = await nodeForPath(canvasId, part.path, hostId, bringIn);
            if (matched !== null && !attachedIds.includes(matched)) attachedIds.push(matched);
          }
        }
        if (attachedIds.length > 0) return attachedIds;
      }
    } catch {
      // Ignore turn request read failures.
    }

    // 4. What the user picked on this canvas.
    const selected = store.selection(canvasId);
    if (selected.length > 0 && (await selectionSourceOf(canvasId)) === "manual") {
      return selected;
    }

    const query = `${userPromptText} ${itemPrompt ?? ""}`;

    // 5. Earlier images of this turn.
    if (turnId) {
      const earlier = store.nodesOfTurn(canvasId, turnId).filter((node) => node.origin !== "user");
      if (earlier.length > 0) {
        const turnSource = store.parentsOf(earlier[0]!.id);
        // Variations made side by side from the turn's source.
        const variations = earlier.filter((node) =>
          sameSet(store.parentsOf(node.id), turnSource),
        );
        const picked = disambiguateSiblingsByPrompt(variations, query);
        if (picked !== null) return [picked];
        return turnSource;
      }
    }

    // 6. The previous turn's images.
    const siblings = store.latestTurnNodes(canvasId, turnId);
    if (siblings.length === 1) return [siblings[0]!.id];
    if (siblings.length > 1) {
      const picked = disambiguateSiblingsByPrompt(siblings, query);
      if (picked !== null) return [picked];
      return [siblings[siblings.length - 1]!.id];
    }

    return [];
  }

  async function captureGeneration(
    threadId: string,
    turnId: string | null,
    item: GeneratedItem,
    itemSeq: number,
  ) {
    const hostId = await threadHost(threadId);
    let bytes: Buffer;
    if (item.path) {
      bytes = await readImage(item.path, hostId);
    } else if (item.result) {
      bytes = Buffer.from(item.result.replace(/^data:[^,]*,/, ""), "base64");
    } else return;

    const parents = await resolveGenerationParents({
      threadId,
      turnId,
      itemId: item.id ?? null,
      itemSeq,
      itemPrompt: item.prompt,
      hostId,
    });
    const [added] = store.add(
      threadId,
      [
        {
          bytes,
          prompt: item.prompt,
          sourcePath: item.path,
          threadId,
          turnId,
          origin: "generated",
        },
      ],
      parents,
    );
    if (!added) return;
    const ids = turnId
      ? store
          .nodesOfTurn(threadId, turnId)
          .filter((node) => node.origin !== "user")
          .map((node) => node.id)
      : [added.node.id];
    // The newest results become the selection, so the user sees what came out.
    store.select(threadId, ids);
    setSelectionSource(threadId, "auto");
    changed(threadId);
  }

  async function scanThread(threadId: string, targetSequence?: number) {
    const cursorKey = `cursor:${threadId}`;
    let cursor = (await bb.storage.kv.get<number>(cursorKey)) ?? 0;
    if (targetSequence !== undefined && targetSequence <= cursor) return;

    let capturedAny = false;
    let sawReplyLifecycle = false;
    let after = cursor;

    for (;;) {
      const rows = await listEventsAdaptive(
        {
          threadId,
          types: ["item/completed", "turn/completed"],
          order: "asc",
          ...(after > 0 ? { afterSeq: after } : {}),
        },
        10,
      );
      if (rows.length === 0) break;

      for (const row of rows) {
        if (row.seq <= after) continue;
        if (row.createdAt >= since) {
          if (row.type === "turn/completed") {
            sawReplyLifecycle = true;
          } else if (row.type === "item/completed") {
            const item = row.data.item;
            if (item.type === "agentMessage") {
              sawReplyLifecycle = true;
            } else if (item.type === "imageGeneration" && item.status === "completed") {
              const turnId = row.scope.kind === "turn" ? row.scope.turnId : null;
              try {
                await captureGeneration(threadId, turnId, item, row.seq);
                capturedAny = true;
              } catch (error) {
                bb.log.warn(`Could not add a generated image from ${threadId}: ${error}`);
              }
            }
          }
        }
        after = row.seq;
      }

      // Persist cursor per page so partial progress survives restarts/errors.
      if (after > cursor) {
        cursor = after;
        await bb.storage.kv.set(cursorKey, cursor);
      }

      if (targetSequence !== undefined && after >= targetSequence) break;
    }

    if (targetSequence !== undefined && targetSequence > cursor) {
      await bb.storage.kv.set(cursorKey, targetSequence);
    }

    if (!capturedAny && sawReplyLifecycle && store.nodes(threadId).length > 0) {
      bb.realtime.publish(THREAD_IMAGES_CHANGED, { threadId });
    }
  }

  const scans = new Map<string, Promise<void>>();
  function enqueueScan(threadId: string, sequence?: number): Promise<void> {
    const next = (scans.get(threadId) ?? Promise.resolve())
      .then(() => scanThread(threadId, sequence))
      .catch((error) => bb.log.warn(`Canvas scan of ${threadId} failed: ${error}`));
    scans.set(threadId, next);
    void next.finally(() => {
      if (scans.get(threadId) === next) scans.delete(threadId);
    });
    return next;
  }

  bb.events.on("experimental_thread.events", ({ thread, sequence }) => {
    void enqueueScan(thread.id, sequence);
  });
  bb.events.on("thread.deleted", ({ thread }) => {
    void bb.storage.kv.delete(`cursor:${thread.id}`);
    store.forgetCanvas(thread.id);
  });

  // ---- The Canvas tab. ----

  bb.http.route("GET", "/image", (c) => {
    const file = c.req.query("file") ?? "";
    if (!FILE_NAME.test(file)) return new Response("Not found", { status: 404 });
    try {
      const bytes = readFileSync(store.filePath({ file }));
      const ext = file.split(".").pop()!;
      const mime =
        ext === "jpg" ? "image/jpeg" : ext === "svg" ? "image/svg+xml" : `image/${ext}`;
      return new Response(bytes, {
        headers: {
          "content-type": mime,
          // Named by content hash, so a file never changes.
          "cache-control": "private, max-age=31536000, immutable",
          "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
          "x-content-type-options": "nosniff",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  bb.rpc.register(rpcContract, {
    state({ canvas: canvasId }) {
      return {
        nodes: store.nodes(canvasId).map(toDto),
        edges: store.edges(canvasId),
        selection: store.selection(canvasId),
      };
    },
    async threadImages({ threadId }) {
      // Catch up any unscanned imageGeneration events (e.g. after a restart)
      // before returning the thread's images.
      await enqueueScan(threadId);

      const nodes = store.nodes(threadId).filter((node) => node.origin !== "user");
      if (nodes.length === 0) return { images: [] };

      type MsgInfo = {
        id: string;
        turnId: string | null;
        startSeq: number;
        endSeq: number | null;
        createdAt: number;
      };
      type ImgEventInfo = {
        turnId: string | null;
        seq: number;
        createdAt: number;
        path: string | null;
      };

      const messagesById = new Map<string, MsgInfo>();
      const imageEvents: ImgEventInfo[] = [];

      // Query only `item/started` here: those events carry no base64 image
      // payloads, so they stay tiny (~10 KB) even in threads with dozens of images.
      try {
        let before: number | undefined;
        for (let page = 0; page < 10; page += 1) {
          const rows = await listEventsAdaptive(
            {
              threadId,
              types: ["item/started"],
              order: "desc",
              ...(before !== undefined ? { beforeSeq: before } : {}),
            },
            100,
          );
          for (const row of rows) {
            const turnId = row.scope.kind === "turn" ? row.scope.turnId : null;
            if (row.type === "item/started") {
              const item = row.data.item;
              if (item.type === "agentMessage") {
                const existing = messagesById.get(item.id);
                if (!existing) {
                  messagesById.set(item.id, {
                    id: item.id,
                    turnId,
                    startSeq: row.seq,
                    endSeq: null,
                    createdAt: row.createdAt,
                  });
                } else {
                  existing.startSeq = Math.min(existing.startSeq, row.seq);
                  existing.createdAt = Math.min(existing.createdAt, row.createdAt);
                }
              } else if (item.type === "imageGeneration") {
                imageEvents.push({
                  turnId,
                  seq: row.seq,
                  createdAt: row.createdAt,
                  path: item.path ?? null,
                });
              }
            }
          }
          if (rows.length < 100) break;
          before = rows[rows.length - 1]!.seq;
        }
      } catch (error) {
        bb.log.warn(`Could not read timeline for ${threadId}: ${error}`);
      }

      const allMessages = [...messagesById.values()].sort(
        (a, b) => a.startSeq - b.startSeq,
      );
      for (let i = 0; i < allMessages.length - 1; i += 1) {
        allMessages[i]!.endSeq = allMessages[i + 1]!.startSeq - 1;
      }
      const messagesByTurn = new Map<string, MsgInfo[]>();
      for (const msg of allMessages) {
        if (!msg.turnId) continue;
        const list = messagesByTurn.get(msg.turnId) ?? [];
        list.push(msg);
        messagesByTurn.set(msg.turnId, list);
      }

      const hostId = await threadHost(threadId);
      const existingPaths = new Set<string>();
      if (hostId) {
        const candidates = new Set<string>();
        for (const node of nodes) {
          candidates.add(store.filePath(node));
          if (node.sourcePath) candidates.add(node.sourcePath);
        }
        try {
          const check = await bb.sdk.hosts.pathsExist({
            hostId,
            paths: [...candidates],
          });
          const results =
            (check as { existingPaths?: string[]; results?: Record<string, boolean> })
              .existingPaths ??
            Object.entries(
              (check as { results?: Record<string, boolean> }).results ?? {},
            )
              .filter(([, exists]) => Boolean(exists))
              .map(([p]) => p);
          for (const p of results) existingPaths.add(p);
        } catch {
          // Fall back to stored local path below.
        }
      }

      const images: ThreadImageDto[] = nodes.map((node) => {
        const storedPath = store.filePath(node);
        let sizeBytes: number | null = null;
        try {
          sizeBytes = statSync(storedPath).size;
        } catch {
          sizeBytes = null;
        }

        // Match this node to its imageGeneration event sequence when available.
        let matchedImageEvent: ImgEventInfo | undefined;
        if (node.sourcePath) {
          matchedImageEvent = imageEvents.find((ev) => ev.path === node.sourcePath);
        }
        if (!matchedImageEvent && node.turnId) {
          const sameTurn = imageEvents.filter((ev) => ev.turnId === node.turnId);
          if (sameTurn.length === 1) {
            matchedImageEvent = sameTurn[0];
          } else if (sameTurn.length > 1) {
            matchedImageEvent = sameTurn.reduce((best, cur) =>
              Math.abs(cur.createdAt - node.createdAt) <
              Math.abs(best.createdAt - node.createdAt)
                ? cur
                : best,
            );
          }
        }
        const imageSeq = matchedImageEvent?.seq ?? null;

        let target: MsgInfo | null = null;
        if (node.turnId) {
          const turnMsgs = messagesByTurn.get(node.turnId) ?? [];
          const afterImage =
            imageSeq !== null
              ? turnMsgs.filter((m) => m.startSeq > imageSeq)
              : turnMsgs.filter((m) => m.createdAt >= node.createdAt - 15_000);
          if (afterImage.length > 0) {
            target = afterImage[afterImage.length - 1]!;
          } else if (imageSeq === null && turnMsgs.length > 0) {
            target = turnMsgs[turnMsgs.length - 1]!;
          }
        } else if (allMessages.length > 0) {
          const after = allMessages.find(
            (m) => m.createdAt >= node.createdAt - 5_000 && m.createdAt <= node.createdAt + 120_000,
          );
          target = after ?? null;
        }

        const ext = node.file.split(".").pop() ?? "png";
        const baseName = node.title
          ? node.title
              .toLowerCase()
              .replace(/[^a-z0-9а-яё_-]+/gi, "-")
              .replace(/^-+|-+$/g, "")
              .slice(0, 48)
          : "";
        const fileName = `${baseName || `image-${node.id}`}.${ext}`;

        let attachmentPath: string | null = null;
        let attachmentHostId: string | null = null;
        if (hostId) {
          if (existingPaths.has(storedPath) || existingPaths.size === 0) {
            attachmentPath = storedPath;
            attachmentHostId = hostId;
          } else if (node.sourcePath && existingPaths.has(node.sourcePath)) {
            attachmentPath = node.sourcePath;
            attachmentHostId = hostId;
          }
        }

        return {
          ...toDto(node),
          turnId: node.turnId,
          mime: node.mime,
          fileName,
          sizeBytes,
          attachmentPath,
          attachmentHostId,
          imageSeq,
          targetMessageId: target?.id ?? null,
          targetMessageSeqMin: target?.startSeq ?? null,
          targetMessageSeqMax: target?.endSeq ?? null,
        };
      });

      return { images };
    },
    async prepareAttachment({ nodeId, threadId }) {
      const node = store.node(nodeId);
      if (!node) throw new Error(`Image #${nodeId} not found`);
      const thread = await bb.sdk.threads.get({ threadId });
      if (!thread.projectId) {
        throw new Error("Thread has no project for attachments");
      }
      const bytes = readFileSync(store.filePath(node));
      const ext = node.file.split(".").pop() ?? "png";
      const baseName = node.title
        ? node.title
            .toLowerCase()
            .replace(/[^a-z0-9а-яё_-]+/gi, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 48)
        : "";
      const filename = `${baseName || `image-${node.id}`}.${ext}`;
      const uploaded = await bb.sdk.projects.attachments.upload({
        projectId: thread.projectId,
        clientFile: new Uint8Array(bytes),
        filename,
        mimeType: node.mime,
      });
      return {
        type: uploaded.type,
        path: uploaded.path,
        name: uploaded.name,
        ...(uploaded.mimeType ? { mimeType: uploaded.mimeType } : {}),
        sizeBytes: uploaded.sizeBytes,
        ...(uploaded.sourceProjectId
          ? { sourceProjectId: uploaded.sourceProjectId }
          : { sourceProjectId: thread.projectId }),
      };
    },
    move({ canvas: canvasId, moves }) {
      store.move(canvasId, moves);
      changed(canvasId);
      return null;
    },
    resize({ canvas: canvasId, id, w }) {
      store.resize(canvasId, id, w);
      changed(canvasId);
      return null;
    },
    rename({ canvas: canvasId, id, title }) {
      store.setTitle(canvasId, id, title);
      changed(canvasId);
      return null;
    },
    select({ canvas: canvasId, ids }) {
      store.select(canvasId, ids);
      setSelectionSource(canvasId, "manual");
      changed(canvasId);
      return null;
    },
    link({ canvas: canvasId, from, to }) {
      if (!store.descendsFrom(from, to)) store.link(canvasId, from, to);
      changed(canvasId);
      return null;
    },
    unlink({ canvas: canvasId, from, to }) {
      store.unlink(canvasId, from, to);
      changed(canvasId);
      return null;
    },
    remove({ canvas: canvasId, ids }) {
      store.remove(canvasId, ids);
      changed(canvasId);
      return null;
    },
    upload({ canvas: canvasId, name, data, x, y }) {
      const bytes = Buffer.from(data, "base64");
      if (bytes.length > MAX_UPLOAD_BYTES) throw new Error("The image is over 30 MB");
      const [added] = store.add(
        canvasId,
        [
          {
            bytes,
            title: name.replace(/\.[a-z0-9]+$/i, ""),
            threadId: threadOf(canvasId),
            origin: "user",
            position: { x, y },
          },
        ],
        [],
      );
      changed(canvasId);
      return { id: added!.node.id };
    },
  });

  // ---- `bb canvas` for agents. ----

  function describe(node: CanvasNode, selected: Set<number>) {
    const edges = store.edges(node.canvas);
    return {
      id: node.id,
      path: store.filePath(node),
      title: node.title,
      prompt: node.prompt,
      size: node.width && node.height ? `${node.width}x${node.height}` : null,
      origin: node.origin,
      threadId: node.threadId,
      parents: edges.filter((edge) => edge.to === node.id).map((edge) => edge.from),
      children: edges.filter((edge) => edge.from === node.id).map((edge) => edge.to),
      selected: selected.has(node.id),
    };
  }
  const tag = (ids: number[]) => ids.map((value) => `#${value}`).join(", ");
  function line(node: ReturnType<typeof describe>) {
    const label = node.title ?? node.prompt;
    const facts = [
      node.size,
      node.parents.length ? `from ${tag(node.parents)}` : "root",
      node.selected ? "selected" : null,
    ].filter(Boolean);
    return [
      `#${node.id}${label ? `  ${label.slice(0, 100)}` : ""}${facts.length ? `  (${facts.join("; ")})` : ""}`,
      `    ${node.path}`,
    ].join("\n");
  }
  const output = (json: boolean, value: unknown, text: string) => ({
    exitCode: 0,
    stdout: json ? JSON.stringify(value, null, 2) : text,
  });
  const jsonOption = { type: "boolean", description: "Print JSON" } as const;
  const threadOption = {
    type: "string",
    description:
      'Whose canvas: a thread id, or "draft" for the New thread screen (default: this thread)',
  } as const;

  /** The canvas a command works on: --thread, else the calling thread. */
  function canvasFor(thread: string | undefined, ctx: { threadId?: string | null }) {
    const chosen = thread?.trim() || ctx.threadId;
    if (!chosen)
      throw new PluginCliError("Which canvas? Each thread has its own.", {
        code: "no_canvas",
        hint: 'Run this from inside a thread, or pass --thread <thread id> (or --thread draft).',
      });
    return chosen;
  }
  /** Lets images still being captured from the thread land first. */
  async function caughtUp(canvasId: string) {
    const threadId = threadOf(canvasId);
    if (threadId) await enqueueScan(threadId);
  }
  const known = (canvasId: string, ids: number[]) => {
    const missing = ids.filter((nodeId) => store.node(nodeId)?.canvas !== canvasId);
    if (missing.length)
      throw new PluginCliError(`No image ${tag(missing)} on this thread's canvas`, {
        code: "not_found",
        hint: "Run `bb canvas list` to see the ids on this canvas.",
      });
    return ids;
  };
  const listed = (canvasId: string, nodes: CanvasNode[], json: boolean, empty: string) => {
    const selected = new Set(store.selection(canvasId));
    const described = nodes.map((node) => describe(node, selected));
    return output(
      json,
      described,
      described.length ? described.map(line).join("\n") : empty,
    );
  };
  /** Refuses links that would make an image its own ancestor. */
  function assertNoLoop(targets: number[], parents: number[]) {
    for (const target of targets)
      for (const parent of parents)
        if (store.descendsFrom(parent, target))
          throw new PluginCliError(`#${parent} is made from #${target}, so it cannot be its source`, {
            code: "loop",
          });
  }

  /** Ids and image files given on the command line, as node ids of the canvas. */
  async function refsToIds(
    canvasId: string,
    refs: readonly string[],
    hostId: string | undefined,
    turnId: string | null,
  ): Promise<number[]> {
    const ids: number[] = [];
    for (const ref of refs.flatMap((value) => value.split(",")).map((value) => value.trim())) {
      if (!ref) continue;
      if (/^#?\d+$/.test(ref)) {
        ids.push(...known(canvasId, parseIds([ref])));
        continue;
      }
      const matched = await nodeForPath(canvasId, ref, hostId, { turnId, origin: "agent" });
      if (matched === null)
        throw new PluginCliError(`Could not read the image ${ref}`, {
          code: "unreadable_file",
          hint: "Pass a canvas id like 12, or an absolute path to an image file.",
        });
      ids.push(matched);
    }
    return [...new Set(ids)];
  }

  bb.cli.register(
    defineCli({
      name: "canvas",
      summary: "Read and change this thread's Image Canvas (images, links, selection)",
      commands: {
        list: cliCommand({
          summary: "Every image on this thread's canvas, with its file, parents and selection",
          options: { json: jsonOption, thread: threadOption },
          async run({ options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            await caughtUp(canvasId);
            return listed(canvasId, store.nodes(canvasId), options.json, "The canvas is empty.");
          },
        }),
        selection: cliCommand({
          summary: "The images selected on this thread's canvas, with their files",
          options: { json: jsonOption, thread: threadOption },
          async run({ options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            await caughtUp(canvasId);
            const selected = new Set(store.selection(canvasId));
            return listed(
              canvasId,
              store.nodes(canvasId).filter((node) => selected.has(node.id)),
              options.json,
              "Nothing is selected on the canvas.",
            );
          },
        }),
        show: cliCommand({
          summary: "One image: file, prompt, parents and children",
          positionals: [
            { name: "id", description: "Node id, like 12 or #12", required: true },
          ],
          options: { json: jsonOption },
          async run({ positionals, options }) {
            const [nodeId] = parseIds([positionals.id]);
            const found = store.node(nodeId!);
            if (!found)
              throw new PluginCliError(`No image #${nodeId}`, {
                code: "not_found",
                hint: "Run `bb canvas list` to see the ids.",
              });
            const node = describe(found, new Set(store.selection(found.canvas)));
            const text = [
              line(node),
              node.prompt ? `prompt: ${node.prompt}` : null,
              `children: ${tag(node.children) || "none"}`,
            ]
              .filter(Boolean)
              .join("\n");
            return output(options.json, node, text);
          },
        }),
        source: cliCommand({
          summary:
            "Declare what the next generated images of this turn are made from (until the next declaration)",
          positionals: [
            {
              name: "sources",
              description:
                "Canvas ids (12, #12, 3,7) or image files; several when combining images",
              variadic: true,
            },
          ],
          options: {
            root: {
              type: "boolean",
              description: "The next images are new, made from nothing on the canvas",
            },
            thread: threadOption,
          },
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const threadId = threadOf(canvasId);
            if (!threadId)
              throw new PluginCliError("Sources are declared inside a thread", {
                code: "no_thread",
              });
            if (options.root === (positionals.sources.length > 0))
              throw new PluginCliError("Pass source ids or files, or --root (not both)", {
                code: "invalid_value",
                hint: "bb canvas source 12   |   bb canvas source 3,7   |   bb canvas source --root",
              });
            await caughtUp(canvasId);
            const turnId = await latestTurnId(threadId);
            const parents = options.root
              ? []
              : await refsToIds(canvasId, positionals.sources, await threadHost(threadId), turnId);
            store.declareSource(canvasId, turnId, await latestItemSeq(threadId), parents);
            if (parents.length) {
              store.select(canvasId, parents);
              setSelectionSource(canvasId, "auto");
              changed(canvasId);
            }
            const described = parents.map((nodeId) => {
              const node = store.node(nodeId)!;
              return `#${nodeId}${node.title ?? node.prompt ? `  ${(node.title ?? node.prompt)!.slice(0, 80)}` : ""}`;
            });
            return {
              exitCode: 0,
              stdout: parents.length
                ? `The next images of this turn will be linked from:\n${described.join("\n")}`
                : "The next images of this turn will start a new chain (no parent).",
            };
          },
        }),
        reparent: cliCommand({
          summary: "Replace the parents of images (fix a wrong link)",
          positionals: [
            { name: "ids", description: "Images to fix", required: true, variadic: true },
          ],
          options: {
            parent: {
              type: "string",
              repeatable: true,
              split: ",",
              description: "Their real source id(s), like 12 or 3,5",
              aliases: ["parents", "from"],
            },
            root: { type: "boolean", description: "Make them roots (no parent)" },
            thread: threadOption,
          },
          constraints: [{ kind: "exactly-one", options: ["parent", "root"] }],
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            await caughtUp(canvasId);
            const targets = known(canvasId, parseIds(positionals.ids));
            const parents = options.root ? [] : known(canvasId, parseIds(options.parent));
            assertNoLoop(targets, parents);
            store.reparent(canvasId, targets, parents);
            changed(canvasId);
            return {
              exitCode: 0,
              stdout: targets
                .map((target) =>
                  parents.length ? `#${target} now comes from ${tag(parents)}` : `#${target} is now a root`,
                )
                .join("\n"),
            };
          },
        }),
        add: cliCommand({
          summary:
            "Put image files on this thread's canvas as children of --parent (default: the declared source, else the selection); they become the selection",
          positionals: [
            {
              name: "files",
              description:
                "Image files (PNG, JPEG, WebP, GIF, SVG); put all variations in one call",
              required: true,
              variadic: true,
            },
          ],
          options: {
            parent: {
              type: "string",
              repeatable: true,
              split: ",",
              description: "Source image id(s) the new images come from, like 12 or 3,5",
              aliases: ["parents", "from"],
            },
            root: {
              type: "boolean",
              description: "No parent: start a new chain even if something is selected",
            },
            title: { type: "string", description: "Short caption shown under the image" },
            prompt: {
              type: "string",
              description: "The prompt or edit that produced the image",
            },
            thread: threadOption,
            json: jsonOption,
          },
          constraints: [{ kind: "at-most-one", options: ["parent", "root"] }],
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const threadId = threadOf(canvasId);
            await caughtUp(canvasId);
            const explicit = known(canvasId, parseIds(options.parent));
            const turnId = await latestTurnId(threadId);
            const declared = threadId
              ? store.sourceBefore(canvasId, turnId, Number.MAX_SAFE_INTEGER)
              : null;
            const selection = store.selection(canvasId);
            const latest = store.latest(canvasId);
            const parents = options.root
              ? []
              : explicit.length
                ? explicit
                : declared && declared.turnId === turnId
                  ? store.existing(canvasId, declared.parents)
                  : selection.length > 0
                    ? selection
                    : latest
                      ? [latest]
                      : [];
            const hostId = await threadHost(threadId);
            const images: NewImage[] = [];
            for (const file of positionals.files) {
              try {
                images.push({
                  bytes: await readImage(file, hostId),
                  title: options.title ?? null,
                  prompt: options.prompt ?? null,
                  sourcePath: file,
                  threadId,
                  turnId,
                  origin: "agent",
                });
              } catch (error) {
                throw new PluginCliError(`Could not read ${file}: ${error}`, {
                  code: "unreadable_file",
                  hint: "Pass an absolute path to an image file.",
                });
              }
            }
            let added;
            try {
              added = store.add(canvasId, images, parents);
            } catch (error) {
              throw new PluginCliError(
                error instanceof Error ? error.message : String(error),
                { code: "not_an_image" },
              );
            }
            store.select(
              canvasId,
              added.map((result) => result.node.id),
            );
            setSelectionSource(canvasId, "auto");
            changed(canvasId);
            const selected = new Set(store.selection(canvasId));
            return output(
              options.json,
              added.map((result) => describe(result.node, selected)),
              added
                .map(
                  (result) =>
                    `${result.created ? "Added" : "Already on the canvas:"} #${result.node.id}` +
                    (parents.length ? ` (from ${tag(parents)})` : ""),
                )
                .join("\n"),
            );
          },
        }),
        select: cliCommand({
          summary: "Select these images (no ids: clear the selection)",
          positionals: [{ name: "ids", description: "Node ids", variadic: true }],
          options: { thread: threadOption },
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const ids = store.select(canvasId, known(canvasId, parseIds(positionals.ids)));
            setSelectionSource(canvasId, "manual");
            changed(canvasId);
            return {
              exitCode: 0,
              stdout: ids.length ? `Selected ${tag(ids)}` : "Selection cleared.",
            };
          },
        }),
        link: cliCommand({
          summary: "Draw a link from a source image to an image made from it",
          positionals: [
            { name: "from", description: "Source node id", required: true },
            { name: "to", description: "Derived node id", required: true },
          ],
          options: { thread: threadOption },
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const [from, to] = known(canvasId, parseIds([positionals.from, positionals.to]));
            assertNoLoop([to!], [from!]);
            store.link(canvasId, from!, to!);
            changed(canvasId);
            return { exitCode: 0, stdout: `Linked #${from} → #${to}` };
          },
        }),
        unlink: cliCommand({
          summary: "Remove the link between two images",
          positionals: [
            { name: "from", description: "Source node id", required: true },
            { name: "to", description: "Derived node id", required: true },
          ],
          options: { thread: threadOption },
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const [from, to] = parseIds([positionals.from, positionals.to]);
            const removed = store.unlink(canvasId, from!, to!);
            changed(canvasId);
            return {
              exitCode: 0,
              stdout: removed ? `Unlinked #${from} → #${to}` : "There was no such link.",
            };
          },
        }),
        move: cliCommand({
          summary: "Move an image to canvas coordinates x y (its top-left corner)",
          positionals: [
            { name: "id", description: "Node id", required: true },
            { name: "x", description: "Left edge", required: true },
            { name: "y", description: "Top edge", required: true },
          ],
          options: { thread: threadOption },
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const [nodeId] = known(canvasId, parseIds([positionals.id]));
            const x = Number(positionals.x);
            const y = Number(positionals.y);
            if (!Number.isFinite(x) || !Number.isFinite(y))
              throw new PluginCliError("x and y must be numbers", {
                code: "invalid_value",
              });
            store.move(canvasId, [{ id: nodeId!, x, y }]);
            changed(canvasId);
            return { exitCode: 0, stdout: `Moved #${nodeId} to ${x}, ${y}` };
          },
        }),
        rename: cliCommand({
          summary: "Set an image's caption (no words: remove it)",
          positionals: [
            { name: "id", description: "Node id", required: true },
            { name: "title", description: "Caption", variadic: true },
          ],
          options: { thread: threadOption },
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const [nodeId] = known(canvasId, parseIds([positionals.id]));
            store.setTitle(canvasId, nodeId!, positionals.title.join(" "));
            changed(canvasId);
            return { exitCode: 0, stdout: `Renamed #${nodeId}` };
          },
        }),
        remove: cliCommand({
          summary: "Take images off this thread's canvas (their source files stay)",
          positionals: [
            { name: "ids", description: "Node ids", required: true, variadic: true },
          ],
          options: { thread: threadOption },
          async run({ positionals, options }, ctx) {
            const canvasId = canvasFor(options.thread, ctx);
            const removed = store.remove(canvasId, known(canvasId, parseIds(positionals.ids)));
            changed(canvasId);
            return { exitCode: 0, stdout: `Removed ${tag(removed)}` };
          },
        }),
      },
    }),
  );

  bb.agents.contributeInstructions(() => INSTRUCTIONS);
}
