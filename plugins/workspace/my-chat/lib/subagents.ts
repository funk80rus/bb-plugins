// Subagents an agent runs inside its own session (such as Claude Code's Agent
// tool) are not bb threads, so the thread tree alone does not show them.
import { useEffect, useRef, useState } from "react";
import { useSdk, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";

export interface Subagent {
  itemId: string;
  description: string;
  status: string;
}

const LIVE = new Set(["pending", "running", "paused"]);
/** Only threads touched lately can still have a subagent at work. */
const RECENT_MS = 24 * 60 * 60 * 1000;
const MAX_THREADS = 30;

/**
 * Running subagents per thread. Starting or finishing one adds an event to its
 * thread, which changes the thread's `updatedAt`, so this reads again then.
 */
export function useSubagents(
  threads: readonly PluginSidebarThread[],
): Map<string, Subagent[]> {
  const sdk = useSdk();
  const [found, setFound] = useState<Map<string, Subagent[]>>(new Map());
  // Answers by thread and version, so a change reads only that thread again.
  const cache = useRef(new Map<string, Subagent[]>());
  const since = Date.now() - RECENT_MS;
  const key = threads
    .filter((thread) => !thread.isArchived && thread.updatedAt > since)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_THREADS)
    .map((thread) => `${thread.id}@${thread.updatedAt}:${thread.status}`)
    .sort()
    .join(",");
  useEffect(() => {
    if (key === "") {
      setFound(new Map());
      return;
    }
    const controller = new AbortController();
    const parts = key.split(",");
    void Promise.all(
      parts.map(async (part): Promise<[string, Subagent[]]> => {
        const threadId = part.split("@")[0]!;
        const known = cache.current.get(part);
        if (known) return [threadId, known];
        try {
          const { backgroundTasks } =
            await sdk.threads.experimental_backgroundTasks.list({
              threadId,
              signal: controller.signal,
            });
          const agents = backgroundTasks
            .filter(
              (task) =>
                task.taskType === "local_agent" && LIVE.has(task.taskStatus),
            )
            .map((task) => ({
              itemId: task.itemId,
              description: task.description,
              status: task.taskStatus,
            }));
          cache.current.set(part, agents);
          return [threadId, agents];
        } catch {
          // A thread that cannot be read shows no subagents.
          return [threadId, []];
        }
      }),
    ).then((pairs) => {
      if (controller.signal.aborted) return;
      const keep = new Set(parts);
      for (const old of cache.current.keys()) {
        if (!keep.has(old)) cache.current.delete(old);
      }
      setFound(new Map(pairs.filter(([, agents]) => agents.length > 0)));
    });
    return () => controller.abort();
  }, [key, sdk]);
  return found;
}
