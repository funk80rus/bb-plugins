// The Chat section's threads: each session and everything spawned under it.
import { useEffect, useMemo, useRef } from "react";
import {
  experimental_useSidebarThreads as useSidebarThreads,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";

export interface ChatTree {
  /** Sessions started in Chat, latest activity anywhere under them first. */
  sessions: PluginSidebarThread[];
  /** Subsessions per thread, oldest first. */
  children: Map<string, PluginSidebarThread[]>;
  /** Latest activity of a thread and everything under it. */
  activity: Map<string, number>;
  /** Every thread that belongs to Chat. */
  byId: Map<string, PluginSidebarThread>;
  loading: boolean;
}

export function buildChatTree(
  threads: readonly PluginSidebarThread[],
): Omit<ChatTree, "loading"> {
  const spawned = new Map<string, PluginSidebarThread[]>();
  for (const thread of threads) {
    if (!thread.parentThreadId) continue;
    const list = spawned.get(thread.parentThreadId) ?? [];
    list.push(thread);
    spawned.set(thread.parentThreadId, list);
  }
  const children = new Map<string, PluginSidebarThread[]>();
  const byId = new Map<string, PluginSidebarThread>();
  const latest = new Map<string, number>();
  const walk = (thread: PluginSidebarThread): number => {
    byId.set(thread.id, thread);
    const kids = (spawned.get(thread.id) ?? [])
      .filter((kid) => !byId.has(kid.id))
      .sort((a, b) => a.createdAt - b.createdAt);
    if (kids.length > 0) children.set(thread.id, kids);
    const time = Math.max(
      thread.updatedAt,
      thread.latestAttentionAt ?? 0,
      ...kids.map(walk),
    );
    latest.set(thread.id, time);
    return time;
  };
  const sessions = threads.filter((t) => t.originPluginId === "my-chat");
  sessions.forEach(walk);
  sessions.sort((a, b) => latest.get(b.id)! - latest.get(a.id)!);
  return { sessions, children, activity: latest, byId };
}

/** Archived threads arrive in pages; finished subagents are often among them. */
const ARCHIVED_PAGES = 10;

export function useChatTree(): ChatTree {
  const {
    threads,
    status,
    experimental_archived: archived,
  } = useSidebarThreads({ experimental_lifecycles: ["active", "archived"] });
  const pages = useRef(0);
  useEffect(() => {
    if (
      archived?.hasNextPage &&
      !archived.isFetchingNextPage &&
      !archived.isFetchNextPageError &&
      pages.current < ARCHIVED_PAGES
    ) {
      pages.current++;
      void archived.fetchNextPage();
    }
  }, [archived]);
  const tree = useMemo(() => buildChatTree(threads), [threads]);
  return { ...tree, loading: status === "loading" };
}
