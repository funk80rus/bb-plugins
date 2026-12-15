import { useMemo, useState } from "react";
import type {
  PluginSidebarProject,
  PluginSidebarThread,
  PluginSidebarThreadsState,
} from "@get-bb/plugin-sdk/app";
import { cn } from "@/lib/utils";
import {
  formatDayLabel,
  getRootThreads,
  localDayKey,
  projectDisplayName,
  threadActivityTime,
} from "@/lib/sidebar-helpers";
import { FocusThreadRow, type ProviderEntry } from "./thread-row";

interface DayBucket {
  dayKey: string;
  label: string;
  threads: PluginSidebarThread[];
}

export function HistoryTab({
  threads,
  projects,
  projectIcons,
  archived,
  providerById,
  childrenByParentId,
  activeThreadId,
  nowMs,
  quickCompleteEnabled,
  onNavigate,
}: {
  threads: readonly PluginSidebarThread[];
  projects: readonly PluginSidebarProject[];
  projectIcons: Readonly<Record<string, string>>;
  archived: PluginSidebarThreadsState["experimental_archived"];
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  activeThreadId: string | null;
  nowMs: number;
  quickCompleteEnabled: boolean;
  onNavigate: () => void;
}) {
  const todayKey = localDayKey(nowMs);
  // Today is expanded by default; older days start collapsed with counts (matching Screenshot 3).
  const [toggledDays, setToggledDays] = useState<Record<string, boolean>>({});

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const buckets = useMemo<DayBucket[]>(() => {
    const roots = getRootThreads(threads);
    const sorted = [...roots].sort(
      (a, b) => threadActivityTime(b) - threadActivityTime(a),
    );
    const map = new Map<string, PluginSidebarThread[]>();
    for (const thread of sorted) {
      const key = localDayKey(threadActivityTime(thread));
      const list = map.get(key) ?? [];
      list.push(thread);
      map.set(key, list);
    }
    return [...map.entries()].map(([dayKey, items]) => ({
      dayKey,
      label: formatDayLabel(dayKey, nowMs),
      threads: items,
    }));
  }, [threads, nowMs]);

  const isDayOpen = (dayKey: string, index: number) => {
    if (dayKey in toggledDays) return toggledDays[dayKey] === true;
    // Today (or the most recent bucket if no threads today) starts expanded.
    return dayKey === todayKey || (index === 0 && buckets[0]?.dayKey === todayKey);
  };

  const toggleDay = (dayKey: string, currentOpen: boolean) => {
    setToggledDays((prev) => ({ ...prev, [dayKey]: !currentOpen }));
  };

  if (buckets.length === 0) {
    return (
      <div className="px-3 py-8 text-center text-xs text-muted-foreground">
        {archived?.status === "loading"
          ? "Loading history…"
          : "No threads in history yet."}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {buckets.map((bucket, idx) => {
        const open = isDayOpen(bucket.dayKey, idx);
        return (
          <div
            key={bucket.dayKey}
            className={cn(
              idx > 0 && "border-t border-sidebar-border/60",
            )}
          >
            <button
              type="button"
              onClick={() => toggleDay(bucket.dayKey, open)}
              aria-expanded={open}
              className={cn(
                "flex w-full items-center justify-between px-2 text-left text-xs transition-colors hover:text-sidebar-foreground",
                open
                  ? "pb-1 pt-2 font-medium text-muted-foreground"
                  : "py-2.5 text-muted-foreground hover:bg-sidebar-accent/40 rounded-md",
              )}
            >
              <span>{bucket.label}</span>
              {!open ? (
                <span className="tabular-nums text-muted-foreground/80">
                  {bucket.threads.length}
                </span>
              ) : null}
            </button>

            {open ? (
              <div className="space-y-0.5 pb-2">
                {bucket.threads.map((thread) => (
                  <FocusThreadRow
                    key={thread.id}
                    thread={thread}
                    projectName={projectDisplayName(
                      projectById.get(thread.projectId),
                    )}
                    projectIconUrl={projectIcons[thread.projectId]}
                    providerById={providerById}
                    childrenByParentId={childrenByParentId}
                    activeThreadId={activeThreadId}
                    nowMs={nowMs}
                    quickCompleteEnabled={quickCompleteEnabled}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}

      {/* Load older archived threads */}
      {archived?.hasNextPage ? (
        <div className="border-t border-sidebar-border/60 pt-2">
          <button
            type="button"
            disabled={archived.isFetchingNextPage}
            onClick={() => void archived.fetchNextPage()}
            className="w-full rounded-md py-2 text-center text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground disabled:opacity-50"
          >
            {archived.isFetchingNextPage
              ? "Loading older threads…"
              : "Load older threads"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
