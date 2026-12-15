import { useEffect, useState } from "react";
import { ThreadChat, useRpc, type JsonValue } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import { sessionId } from "@/components/chat-page";

function readParams(params: JsonValue | null): {
  sourceThreadId: string | null;
  nonce: string;
} {
  if (typeof params === "object" && params !== null && !Array.isArray(params)) {
    const rec = params as Record<string, unknown>;
    return {
      sourceThreadId:
        typeof rec.sourceThreadId === "string" && rec.sourceThreadId
          ? rec.sourceThreadId
          : null,
      nonce:
        typeof rec.nonce === "string" || typeof rec.nonce === "number"
          ? String(rec.nonce)
          : "default",
    };
  }
  return { sourceThreadId: null, nonce: "default" };
}

export function ChatSideChatTab({
  subPath,
  params,
}: {
  subPath: string;
  params: JsonValue | null;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const parsed = readParams(params);
  const sourceThreadId = parsed.sourceThreadId ?? sessionId(subPath);
  const storageKey = sourceThreadId
    ? `my-chat:side-chat:${sourceThreadId}:${parsed.nonce}`
    : null;

  const [sideThreadId, setSideThreadId] = useState<string | null>(() => {
    if (!storageKey) return null;
    try {
      return sessionStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sourceThreadId || sideThreadId) return;
    let cancelled = false;
    rpc
      .call("startSideChat", { sourceThreadId })
      .then(({ threadId }) => {
        if (cancelled) return;
        if (storageKey) {
          try {
            sessionStorage.setItem(storageKey, threadId);
          } catch {
            // ignore storage errors
          }
        }
        setSideThreadId(threadId);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, sourceThreadId, sideThreadId, storageKey]);

  if (!sourceThreadId) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Open a Chat session to start a side chat.
      </div>
    );
  }

  if (error) {
    return <div className="p-4 text-xs text-destructive">{error}</div>;
  }

  if (!sideThreadId) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Starting side chat…
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <ThreadChat
        key={sideThreadId}
        threadId={sideThreadId}
        variant="compact"
        permissionPolicy="inherit"
        className="min-h-0 flex-1"
      />
    </div>
  );
}
