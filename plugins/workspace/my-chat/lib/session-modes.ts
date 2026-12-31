// Which mode (Chat or Research) each session was started in.
import { useEffect, useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { Mode, rpcContract } from "../server";

/** A session keeps its mode for good, so answers are kept until a reload. */
const known = new Map<string, Mode>();
/** The server takes this many ids in one call. */
const BATCH = 200;

/** Called when a session starts, so that its row needs no lookup. */
export function rememberMode(threadId: string, mode: Mode) {
  known.set(threadId, mode);
}

/** The mode of a session, or null while it is being looked up. */
export function useSessionModes(
  threadIds: readonly string[],
): (threadId: string) => Mode | null {
  const rpc = useRpc<typeof rpcContract>();
  const [, redraw] = useState(0);
  const missing = threadIds
    .filter((id) => !known.has(id))
    .sort()
    .join(",");
  useEffect(() => {
    if (missing === "") return;
    let current = true;
    const ids = missing.split(",");
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      batches.push(ids.slice(i, i + BATCH));
    }
    void Promise.all(
      batches.map((batch) =>
        rpc.call("modes", { threadIds: batch }).then(
          (modes) => {
            for (const id of batch) known.set(id, modes[id] ?? "chat");
          },
          // Without an answer the session is listed under Chat.
          () => {
            for (const id of batch) known.set(id, "chat");
          },
        ),
      ),
    ).then(() => {
      if (current) redraw((n) => n + 1);
    });
    return () => {
      current = false;
    };
  }, [missing, rpc]);
  return (threadId) => known.get(threadId) ?? null;
}
