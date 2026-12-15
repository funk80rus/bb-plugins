import type {
  PluginSidebarProject,
  PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import type { FocusSort, ProjectGroup, ProjectsSort } from "../server";

export const PERSONAL_GROUP_ID = "__personal__";

/** Format an epoch timestamp as compact relative age like "44s", "4h", "1d". */
export function formatRelativeTime(timestampMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return `${Math.max(1, diffSec)}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth}mo`;
  return `${Math.floor(diffDay / 365)}y`;
}

/** Local calendar day key (YYYY-MM-DD) for grouping History threads. */
export function localDayKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Human-friendly label for a local day key ("Today", "Yesterday", "Dec 8, 2026"). */
export function formatDayLabel(dayKey: string, nowMs: number): string {
  const todayKey = localDayKey(nowMs);
  if (dayKey === todayKey) return "Today";
  const yesterday = new Date(nowMs);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey === localDayKey(yesterday.getTime())) return "Yesterday";
  const [y, m, d] = dayKey.split("-").map(Number);
  const date = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Build a map of parentThreadId -> direct child threads (newest activity first). */
export function buildChildrenMap(
  threads: readonly PluginSidebarThread[],
): Map<string, PluginSidebarThread[]> {
  const map = new Map<string, PluginSidebarThread[]>();
  for (const thread of threads) {
    if (thread.isHidden || !thread.parentThreadId) continue;
    const list = map.get(thread.parentThreadId) ?? [];
    list.push(thread);
    map.set(thread.parentThreadId, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => threadActivityTime(b) - threadActivityTime(a));
  }
  return map;
}

/** Count all visible descendants of a thread (avoiding cycles). */
export function countDescendants(
  threadId: string,
  childrenMap: ReadonlyMap<string, readonly PluginSidebarThread[]>,
  visited = new Set<string>(),
): number {
  const direct = childrenMap.get(threadId);
  if (!direct || direct.length === 0) return 0;
  let total = 0;
  for (const child of direct) {
    if (visited.has(child.id)) continue;
    visited.add(child.id);
    total += 1 + countDescendants(child.id, childrenMap, visited);
  }
  return total;
}

/** Canonical last-activity timestamp for a thread. */
export function threadActivityTime(thread: PluginSidebarThread): number {
  return Math.max(
    thread.updatedAt ?? 0,
    thread.latestAttentionAt ?? 0,
    thread.createdAt ?? 0,
  );
}

/** Return root visible threads (threads with no visible parent in the set). */
export function getRootThreads(
  threads: readonly PluginSidebarThread[],
): PluginSidebarThread[] {
  const visible = threads.filter((t) => !t.isHidden);
  const visibleIds = new Set(visible.map((t) => t.id));
  return visible.filter(
    (t) => !t.parentThreadId || !visibleIds.has(t.parentThreadId),
  );
}

/** Sort threads for the Focus tab. */
export function sortFocusThreads(
  threads: readonly PluginSidebarThread[],
  sort: FocusSort,
): PluginSidebarThread[] {
  const copy = [...threads];
  copy.sort((a, b) => {
    if (sort === "title") {
      return a.displayTitle.localeCompare(b.displayTitle, undefined, {
        sensitivity: "base",
      });
    }
    if (sort === "created") {
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    }
    return threadActivityTime(b) - threadActivityTime(a);
  });
  return copy;
}

/** The `limit` threads with the latest activity, however the list is sorted. */
export function mostRecentThreads(
  threads: readonly PluginSidebarThread[],
  limit: number,
): PluginSidebarThread[] {
  return sortFocusThreads(threads, "activity").slice(0, limit);
}

/** Sort pinned threads: manual pinSortKey first if present, else pinnedAt / activity. */
export function sortPinnedThreads(
  threads: readonly PluginSidebarThread[],
  sort: FocusSort,
): PluginSidebarThread[] {
  const copy = [...threads];
  if (sort !== "activity") {
    return sortFocusThreads(copy, sort);
  }
  copy.sort((a, b) => {
    const aKey = a.pinSortKey ?? null;
    const bKey = b.pinSortKey ?? null;
    if (aKey !== null && bKey !== null && aKey !== bKey) {
      return aKey.localeCompare(bKey);
    }
    return threadActivityTime(b) - threadActivityTime(a);
  });
  return copy;
}

export interface GroupedProjectsSection {
  id: string;
  name: string;
  isBuiltinPersonal: boolean;
  collapsed: boolean;
  projects: PluginSidebarProject[];
}

/** Partition visible projects into custom groups + built-in Personal group. */
export function groupProjects(args: {
  projects: readonly PluginSidebarProject[];
  groups: readonly ProjectGroup[];
  projectGroupMap: Readonly<Record<string, string>>;
  hiddenProjectIds: readonly string[];
  removedProjectIds?: readonly string[];
  personalGroupCollapsed: boolean;
  sort: ProjectsSort;
  latestActivityByProject: ReadonlyMap<string, number>;
}): {
  sections: GroupedProjectsSection[];
  hiddenProjects: PluginSidebarProject[];
  removedProjects: PluginSidebarProject[];
} {
  const hiddenSet = new Set(args.hiddenProjectIds);
  const removedSet = new Set(args.removedProjectIds ?? []);
  const validGroupIds = new Set(args.groups.map((g) => g.id));
  const buckets = new Map<string, PluginSidebarProject[]>();
  const hiddenProjects: PluginSidebarProject[] = [];
  const removedProjects: PluginSidebarProject[] = [];

  for (const group of args.groups) {
    buckets.set(group.id, []);
  }
  buckets.set(PERSONAL_GROUP_ID, []);

  for (const project of args.projects) {
    if (removedSet.has(project.id)) {
      removedProjects.push(project);
      continue;
    }
    if (hiddenSet.has(project.id)) {
      hiddenProjects.push(project);
      continue;
    }
    const assigned = args.projectGroupMap[project.id];
    const target =
      assigned && validGroupIds.has(assigned) ? assigned : PERSONAL_GROUP_ID;
    const list = buckets.get(target) ?? [];
    list.push(project);
    buckets.set(target, list);
  }

  const sortProjects = (list: PluginSidebarProject[]) => {
    list.sort((a, b) => {
      if (args.sort === "name") {
        if (a.isPersonal !== b.isPersonal) return a.isPersonal ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      }
      const aAct = args.latestActivityByProject.get(a.id) ?? 0;
      const bAct = args.latestActivityByProject.get(b.id) ?? 0;
      if (aAct !== bAct) return bAct - aAct;
      if (a.isPersonal !== b.isPersonal) return a.isPersonal ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
  };

  for (const list of buckets.values()) sortProjects(list);
  sortProjects(hiddenProjects);
  sortProjects(removedProjects);

  const sections: GroupedProjectsSection[] = [
    ...args.groups.map((group) => ({
      id: group.id,
      name: group.name,
      isBuiltinPersonal: false,
      collapsed: group.collapsed,
      projects: buckets.get(group.id) ?? [],
    })),
    {
      id: PERSONAL_GROUP_ID,
      name: "Personal",
      isBuiltinPersonal: true,
      collapsed: args.personalGroupCollapsed,
      projects: buckets.get(PERSONAL_GROUP_ID) ?? [],
    },
  ];

  return { sections, hiddenProjects, removedProjects };
}

/** Friendly display name for a project (Personal project shows "General" or its name). */
export function projectDisplayName(
  project: PluginSidebarProject | undefined,
): string {
  if (!project) return "General";
  return project.name;
}

/**
 * Chat sessions and every thread they spawned (subagents, theirs, and so on)
 * live in the Chat section, so Home leaves the whole tree out.
 */
export function withoutChatThreads<T extends ChatTreeThread>(
  threads: readonly T[],
): T[] {
  const chat = chatThreadIds(threads);
  return threads.filter((t) => !chat.has(t.id));
}

interface ChatTreeThread {
  id: string;
  parentThreadId: string | null;
  originPluginId: string | null;
}

/** Ids of Chat sessions and of every thread spawned under them. */
export function chatThreadIds(threads: readonly ChatTreeThread[]): Set<string> {
  const children = new Map<string, ChatTreeThread[]>();
  for (const thread of threads) {
    if (!thread.parentThreadId) continue;
    const list = children.get(thread.parentThreadId) ?? [];
    list.push(thread);
    children.set(thread.parentThreadId, list);
  }
  const chat = new Set<string>();
  const queue = threads.filter((t) => t.originPluginId === "my-chat");
  while (queue.length > 0) {
    const thread = queue.pop()!;
    if (chat.has(thread.id)) continue;
    chat.add(thread.id);
    queue.push(...(children.get(thread.id) ?? []));
  }
  return chat;
}
