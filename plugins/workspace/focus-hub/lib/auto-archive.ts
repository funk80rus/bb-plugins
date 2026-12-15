import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { withoutChatThreads } from "./sidebar-helpers";

type ListedThread = Awaited<
  ReturnType<BbPluginApi["sdk"]["threads"]["list"]>
>[number];

export const MS_PER_DAY = 24 * 60 * 60 * 1000;

const BUSY_STATUSES = new Set([
  "active",
  "starting",
  "pending",
  "provisioning",
  "stopping",
  "waiting-for-host",
]);

function isThreadBusyOrProtected(thread: ListedThread): boolean {
  if (thread.pinnedAt !== null) return true;
  if (thread.hasPendingInteraction) return true;
  if (thread.queuedWork === "waiting") return true;
  if (BUSY_STATUSES.has(thread.status)) return true;
  if (BUSY_STATUSES.has(thread.runtime.displayStatus)) return true;
  const act = thread.activity;
  if (
    act.activeBackgroundAgentCount > 0 ||
    act.activeBackgroundCommandCount > 0 ||
    act.activePlanModeCount > 0 ||
    act.activeWorkflowCount > 0
  ) {
    return true;
  }
  return false;
}

function threadLastActivityMs(thread: ListedThread): number {
  return Math.max(
    thread.updatedAt ?? 0,
    thread.latestAttentionAt ?? 0,
    thread.createdAt ?? 0,
  );
}

export interface AutoArchiveCandidate {
  threadId: string;
  hasChildren: boolean;
  lastActivityMs: number;
}

/**
 * Pure selection of root active threads eligible for auto-archiving:
 * - Root threads only (no active parent or lifecycle owner)
 * - Not archived, not deleted, not pinned
 * - Neither the root nor any descendant is running, waiting for input,
 *   holding queued work, running background tasks/workflows, or pinned
 * - Latest activity across the entire root+descendants tree is older than `inactiveDays`
 */
export function selectAutoArchiveCandidates(
  threads: readonly ListedThread[],
  nowMs: number,
  inactiveDays: number,
): AutoArchiveCandidate[] {
  const cutoffMs = nowMs - Math.max(1, inactiveDays) * MS_PER_DAY;
  const active = threads.filter(
    (t) => t.archivedAt === null && t.deletedAt === null,
  );
  const byId = new Map(active.map((t) => [t.id, t]));

  // Map parent/owner id -> direct dependents
  const childrenByOwner = new Map<string, ListedThread[]>();
  const addLink = (ownerId: string | null, child: ListedThread) => {
    if (!ownerId || !byId.has(ownerId)) return;
    const list = childrenByOwner.get(ownerId) ?? [];
    if (!list.some((item) => item.id === child.id)) {
      list.push(child);
      childrenByOwner.set(ownerId, list);
    }
  };
  for (const thread of active) {
    addLink(thread.parentThreadId, thread);
    addLink(thread.lifecycleOwnerThreadId, thread);
  }

  const collectSubtree = (root: ListedThread): ListedThread[] => {
    const visited = new Set<string>([root.id]);
    const stack: ListedThread[] = [root];
    const result: ListedThread[] = [];
    while (stack.length > 0) {
      const node = stack.pop()!;
      result.push(node);
      for (const child of childrenByOwner.get(node.id) ?? []) {
        if (!visited.has(child.id)) {
          visited.add(child.id);
          stack.push(child);
        }
      }
    }
    return result;
  };

  const candidates: AutoArchiveCandidate[] = [];
  for (const thread of active) {
    // Only evaluate root threads (threads whose parent/owner is absent or not in active list).
    const hasActiveParent =
      (thread.parentThreadId !== null && byId.has(thread.parentThreadId)) ||
      (thread.lifecycleOwnerThreadId !== null &&
        byId.has(thread.lifecycleOwnerThreadId));
    if (hasActiveParent) continue;

    const subtree = collectSubtree(thread);
    if (subtree.some(isThreadBusyOrProtected)) continue;

    let latestMs = 0;
    for (const node of subtree) {
      const ts = threadLastActivityMs(node);
      if (ts > latestMs) latestMs = ts;
    }
    if (latestMs <= cutoffMs) {
      candidates.push({
        threadId: thread.id,
        hasChildren: subtree.length > 1,
        lastActivityMs: latestMs,
      });
    }
  }

  return candidates;
}

/** Fetch all non-archived visible threads by paging through bb.sdk.threads.list. */
export async function listAllActiveThreads(
  bb: BbPluginApi,
): Promise<ListedThread[]> {
  const PAGE_SIZE = 200;
  const all: ListedThread[] = [];
  let offset = 0;
  for (;;) {
    const page = await bb.sdk.threads.list({
      archived: false,
      includeHidden: false,
      limit: PAGE_SIZE,
      offset,
    });
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
    if (offset >= 10_000) break;
  }
  // Chat's sessions and their subagents aren't Focus threads.
  return withoutChatThreads(all);
}

export interface AutoArchiveRunResult {
  archivedIds: string[];
  checkedCount: number;
  inactiveDays: number;
}

/** Run one auto-archive pass and archive every qualifying root thread. */
export async function archiveInactiveThreads(
  bb: BbPluginApi,
  inactiveDays: number,
  nowMs = Date.now(),
): Promise<AutoArchiveRunResult> {
  const threads = await listAllActiveThreads(bb);
  const candidates = selectAutoArchiveCandidates(threads, nowMs, inactiveDays);
  const archivedIds: string[] = [];

  for (const candidate of candidates) {
    try {
      if (candidate.hasChildren) {
        await bb.sdk.threads.archiveAll({ threadId: candidate.threadId });
      } else {
        await bb.sdk.threads.archive({ threadId: candidate.threadId });
      }
      archivedIds.push(candidate.threadId);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      bb.log.warn(
        `Auto-archive failed for thread ${candidate.threadId}: ${message}`,
      );
    }
  }

  if (archivedIds.length > 0) {
    bb.log.info(
      `Auto-archived ${archivedIds.length} inactive thread(s) older than ${inactiveDays} day(s).`,
    );
  }

  return {
    archivedIds,
    checkedCount: threads.length,
    inactiveDays,
  };
}
