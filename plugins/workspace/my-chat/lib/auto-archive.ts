// Marks Chat sessions as done (archives them) after days without activity, the
// way Focus Hub does it for Home. Home leaves Chat's threads to this.
import type { BbPluginApi } from "@get-bb/plugin-sdk";

type ListedThread = Awaited<
  ReturnType<BbPluginApi["sdk"]["threads"]["list"]>
>[number];

/** The fields the choice is made on. */
export type SweepThread = Pick<
  ListedThread,
  | "id"
  | "parentThreadId"
  | "originPluginId"
  | "archivedAt"
  | "deletedAt"
  | "pinnedAt"
  | "hasPendingInteraction"
  | "queuedWork"
  | "status"
  | "updatedAt"
  | "latestAttentionAt"
  | "createdAt"
> & {
  runtime: Pick<ListedThread["runtime"], "displayStatus">;
  activity: Pick<
    ListedThread["activity"],
    | "activeBackgroundAgentCount"
    | "activeBackgroundCommandCount"
    | "activePlanModeCount"
    | "activeWorkflowCount"
  >;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE = 200;
const BUSY = new Set([
  "active",
  "starting",
  "pending",
  "provisioning",
  "stopping",
  "waiting-for-host",
]);

function keeps(thread: SweepThread): boolean {
  const { activity } = thread;
  return (
    thread.pinnedAt !== null ||
    thread.hasPendingInteraction ||
    thread.queuedWork === "waiting" ||
    BUSY.has(thread.status) ||
    BUSY.has(thread.runtime.displayStatus) ||
    activity.activeBackgroundAgentCount > 0 ||
    activity.activeBackgroundCommandCount > 0 ||
    activity.activePlanModeCount > 0 ||
    activity.activeWorkflowCount > 0
  );
}

/**
 * Chat sessions with no activity for `days`, counting everything spawned under
 * them. A session stays while it or anything under it is pinned, at work,
 * waiting for an answer or holding a queued message.
 */
export function inactiveSessions(
  threads: readonly SweepThread[],
  nowMs: number,
  days: number,
): { id: string; hasChildren: boolean }[] {
  const live = threads.filter(
    (t) => t.archivedAt === null && t.deletedAt === null,
  );
  const children = new Map<string, SweepThread[]>();
  for (const thread of live) {
    if (!thread.parentThreadId) continue;
    const list = children.get(thread.parentThreadId) ?? [];
    list.push(thread);
    children.set(thread.parentThreadId, list);
  }
  const cutoff = nowMs - Math.max(1, days) * DAY_MS;
  return live
    .filter((t) => t.originPluginId === "my-chat")
    .flatMap((session) => {
      const tree = new Set([session]);
      for (const thread of tree) {
        for (const kid of children.get(thread.id) ?? []) tree.add(kid);
      }
      const all = [...tree];
      if (all.some(keeps)) return [];
      const latest = Math.max(
        ...all.map((t) =>
          Math.max(t.updatedAt, t.latestAttentionAt ?? 0, t.createdAt),
        ),
      );
      return latest <= cutoff
        ? [{ id: session.id, hasChildren: all.length > 1 }]
        : [];
    });
}

/** Archives every inactive session and returns how many it archived. */
export async function archiveInactiveSessions(
  bb: BbPluginApi,
  days: number,
): Promise<number> {
  const threads: ListedThread[] = [];
  for (let offset = 0; offset < 10_000; offset += PAGE) {
    const page = await bb.sdk.threads.list({
      archived: false,
      includeHidden: false,
      limit: PAGE,
      offset,
    });
    threads.push(...page);
    if (page.length < PAGE) break;
  }
  let archived = 0;
  for (const { id, hasChildren } of inactiveSessions(
    threads,
    Date.now(),
    days,
  )) {
    try {
      if (hasChildren) await bb.sdk.threads.archiveAll({ threadId: id });
      else await bb.sdk.threads.archive({ threadId: id });
      archived++;
    } catch (error) {
      bb.log.warn(
        `Could not archive ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (archived > 0) {
    bb.log.info(`Archived ${archived} session(s) inactive for ${days} day(s).`);
  }
  return archived;
}
