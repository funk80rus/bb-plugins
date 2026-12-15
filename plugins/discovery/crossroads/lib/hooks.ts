import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";

export const CHANGED = "crossroads-changed";
export const PANEL = "crossroads";

export type Rpc = ReturnType<typeof useRpc<typeof rpcContract>>;

export function useCrossroadsRpc(): Rpc {
  return useRpc<typeof rpcContract>();
}

/**
 * Runs an RPC read, re-runs it when its inputs change or the server says
 * something changed, and keeps the last good value while it reloads.
 */
export function useQuery<T>(load: (rpc: Rpc) => Promise<T>, deps: readonly unknown[]) {
  const rpc = useCrossroadsRpc();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const version = useRef(0);
  const refetch = useCallback(() => {
    const mine = ++version.current;
    loadRef.current(rpc).then(
      (next) => {
        if (mine !== version.current) return;
        setData(next);
        setError(null);
      },
      (cause: unknown) => {
        if (mine !== version.current) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rpc, ...deps]);
  useEffect(() => {
    refetch();
  }, [refetch]);
  // Bursts of changes (a refresh checks people one by one) load once.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useRealtime(CHANGED, () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(refetch, 250);
  });
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return { data, error, refetch, rpc };
}

export function useOverview() {
  return useQuery((rpc) => rpc.call("overview", null), []);
}

/** Navigation badge: new plugins and releases since the feed was last opened. */
export function useCrossroadsBadge() {
  const { data } = useOverview();
  const unread = data?.unread ?? 0;
  if (unread <= 0) return null;
  return {
    count: unread,
    label: `${unread} new from people you follow`,
  };
}

export function timeAgo(at: number | null): string {
  if (!at) return "";
  const seconds = Math.max(0, (Date.now() - at) / 1000);
  if (seconds < 60) return "just now";
  const minutes = seconds / 60;
  if (minutes < 60) return `${Math.floor(minutes)} min ago`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.floor(hours)} h ago`;
  const days = hours / 24;
  if (days < 30) return `${Math.floor(days)} d ago`;
  return new Date(at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: days > 330 ? "numeric" : undefined,
  });
}

/** subPath → page. Segments are percent-encoded as they appear in the URL. */
export type Route =
  | { page: "feed" }
  | { page: "starred" }
  | { page: "discover" }
  | { page: "person"; login: string };

export function parseRoute(subPath: string): Route {
  const [head, second] = subPath.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  if (head === "starred") return { page: "starred" };
  if (head === "discover") return { page: "discover" };
  if (head === "u" && second) return { page: "person", login: second };
  return { page: "feed" };
}

export function routePath(route: Route): string {
  switch (route.page) {
    case "feed":
      return "";
    case "person":
      return `u/${route.login}`;
    default:
      return route.page;
  }
}
