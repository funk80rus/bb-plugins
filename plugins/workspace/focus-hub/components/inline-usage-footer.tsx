import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders as useProviders,
  useRealtime,
  useRpc,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { cn } from "@/lib/utils";
import type {
  ProviderUsageResponse,
  UsageProvider,
  UsageWindow,
  rpcContract,
} from "../server";

const FOOTER_ITEM_SELECTOR =
  '[data-sidebar="footer"] [data-footer-item="plugin:bb--provider-usage/usage"]';
const NATIVE_TRIGGER_SELECTOR =
  'button[data-testid="plugin-sidebar-footer-item-bb--provider-usage-usage"]';
const HOST_ATTR = "data-focus-hub-usage-host";
const POLL_MS = 2 * 60_000;

function formatResetShort(resetsAt: string | null): string | null {
  if (!resetsAt) return null;
  const diffMs = new Date(resetsAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return null;
  if (diffMs <= 0) return "now";
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return mins % 60 === 0 ? `${hrs}h` : `${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return hrs % 24 === 0 ? `${days}d` : `${days}d ${hrs % 24}h`;
}

function pickSummaryWindow(
  windows: readonly UsageWindow[],
  mode: "max" | "primary",
): UsageWindow | null {
  if (windows.length === 0) return null;
  if (mode === "primary") {
    const fiveHour = windows.find((w) => /5\s*h|five-hour/i.test(w.label));
    return fiveHour ?? windows[0] ?? null;
  }
  let best = windows[0]!;
  for (const w of windows) {
    if (w.usedPercent > best.usedPercent) best = w;
  }
  return best;
}

function formatTooltip(provider: UsageProvider): string {
  const usage = provider.usage;
  if (!usage || usage.status !== "ok") return provider.displayName;
  const header = usage.planLabel
    ? `${provider.displayName} (${usage.planLabel})`
    : provider.displayName;
  const lines = usage.windows.map((w) => {
    const reset = formatResetShort(w.resetsAt);
    const pct = `${Math.round(w.usedPercent)}%`;
    return reset ? `${w.label}: ${pct} · resets in ${reset}` : `${w.label}: ${pct}`;
  });
  return [header, ...lines].join("\n");
}

function toneClass(usedPercent: number): string {
  if (usedPercent >= 95) return "text-destructive";
  if (usedPercent >= 80) return "text-amber-500 dark:text-amber-400";
  return "text-muted-foreground";
}

function InlineUsageStrip({
  usageMode,
  onOpenNative,
}: {
  usageMode: "max" | "primary";
  onOpenNative: () => void;
}) {
  const scope = usePortalScopeProps();
  const rpc = useRpc<typeof rpcContract>();
  const { providers: directoryProviders } = useProviders();
  const [data, setData] = useState<ProviderUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const directoryById = useMemo(
    () => new Map(directoryProviders.map((p) => [p.id, p])),
    [directoryProviders],
  );

  const fetchUsage = useCallback(
    (force = false) => {
      rpc
        .call("get_provider_usage", { force })
        .then((res) => {
          setData(res);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    },
    [rpc],
  );

  useEffect(() => {
    fetchUsage(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") fetchUsage(false);
    }, POLL_MS);
    const onFocus = () => fetchUsage(false);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [fetchUsage]);

  useRealtime("usage-changed", () => fetchUsage(false));

  const items = useMemo(() => {
    const machines = data?.machines ?? [];
    // Prefer a connected shared pool or primary connected host with providers.
    const source =
      machines.find(
        (m) => m.id.startsWith("source:") && m.providers.length > 0,
      ) ??
      machines.find((m) => m.status === "connected" && m.providers.length > 0) ??
      machines[0];
    if (!source) return [];

    // Deduplicate by providerId keeping the entry with ok usage.
    const byProvider = new Map<string, UsageProvider>();
    for (const entry of source.providers) {
      if (entry.usage?.status !== "ok" || entry.usage.windows.length === 0) {
        continue;
      }
      if (!byProvider.has(entry.providerId)) {
        byProvider.set(entry.providerId, entry);
      }
    }
    return [...byProvider.values()];
  }, [data]);

  return (
    <div
      {...scope}
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.length > 0 ? (
        items.map((item) => {
          const windows =
            item.usage?.status === "ok" ? item.usage.windows : [];
          const picked = pickSummaryWindow(windows, usageMode);
          const pct = picked ? Math.round(picked.usedPercent) : 0;
          const dirProvider = directoryById.get(item.providerId);
          const iconProvider = dirProvider ?? {
            id: item.providerId,
            logoUrl: item.logoUrl,
            icon: item.icon,
            strings: item.strings,
          };

          return (
            <button
              key={item.id}
              type="button"
              onClick={onOpenNative}
              title={formatTooltip(item)}
              aria-label={`${item.displayName}: ${pct}% used. Click to view details.`}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1 text-[11px] font-medium tabular-nums transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                toneClass(pct),
              )}
            >
              <ProviderIcon
                providerKind="agent"
                provider={iconProvider}
                fallback="Bot"
                aria-hidden
                className="size-3 shrink-0 opacity-85"
              />
              <span>{pct}%</span>
            </button>
          );
        })
      ) : (
        <button
          type="button"
          onClick={onOpenNative}
          title={loading ? "Loading provider usage…" : "Provider usage"}
          aria-label="Provider usage"
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
        >
          <Icon name="ChartColumn" aria-hidden className="size-3.5 shrink-0" />
          {loading ? <span className="text-[11px]">…</span> : null}
        </button>
      )}
    </div>
  );
}

/**
 * App-wide overlay that portals the compact inline provider usage strip
 * directly into BB's sidebar footer when `inlineUsageBar` is enabled.
 * Restores the native ChartColumn icon cleanly when disabled or unmounted.
 */
export function InlineUsageFooterOverlay() {
  const { values, isLoading } = useSettings();
  const enabled = !isLoading && values?.inlineUsageBar === true;
  const usageMode =
    values?.usageDisplayMode === "primary" ? "primary" : "max";

  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const nativeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!enabled) {
      setPortalTarget(null);
      nativeBtnRef.current = null;
      return;
    }

    let currentLi: HTMLElement | null = null;
    let currentBtn: HTMLButtonElement | null = null;
    let currentHost: HTMLDivElement | null = null;
    let savedLiFlex = "";
    let savedLiMinWidth = "";
    let savedBtnDisplay = "";

    const cleanupAttached = () => {
      if (currentHost && currentHost.isConnected) {
        currentHost.remove();
      }
      if (currentBtn) {
        currentBtn.style.display = savedBtnDisplay;
      }
      if (currentLi) {
        currentLi.style.flex = savedLiFlex;
        currentLi.style.minWidth = savedLiMinWidth;
      }
      currentLi = null;
      currentBtn = null;
      currentHost = null;
      nativeBtnRef.current = null;
      setPortalTarget(null);
    };

    const syncMount = () => {
      const li = document.querySelector<HTMLElement>(FOOTER_ITEM_SELECTOR);
      if (!li) {
        if (currentLi) cleanupAttached();
        return;
      }
      if (li === currentLi && currentHost?.isConnected) return;

      if (currentLi) cleanupAttached();

      const nativeBtn = li.querySelector<HTMLButtonElement>(
        NATIVE_TRIGGER_SELECTOR,
      );
      savedLiFlex = li.style.flex;
      savedLiMinWidth = li.style.minWidth;
      li.style.flex = "1 1 0%";
      li.style.minWidth = "0";

      if (nativeBtn) {
        savedBtnDisplay = nativeBtn.style.display;
        nativeBtn.style.display = "none";
        nativeBtnRef.current = nativeBtn;
      }

      let host = li.querySelector<HTMLDivElement>(`div[${HOST_ATTR}]`);
      if (!host) {
        host = document.createElement("div");
        host.setAttribute(HOST_ATTR, "");
        host.style.display = "flex";
        host.style.alignItems = "center";
        host.style.minWidth = "0";
        host.style.width = "100%";
        li.appendChild(host);
      }

      currentLi = li;
      currentBtn = nativeBtn;
      currentHost = host;
      setPortalTarget(host);
    };

    syncMount();

    const observer = new MutationObserver(() => {
      syncMount();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      cleanupAttached();
    };
  }, [enabled]);

  const openNativeDisclosure = useCallback(() => {
    const btn =
      nativeBtnRef.current ??
      document.querySelector<HTMLButtonElement>(NATIVE_TRIGGER_SELECTOR);
    btn?.click();
  }, []);

  if (!enabled || !portalTarget) return null;

  return createPortal(
    <InlineUsageStrip
      usageMode={usageMode}
      onOpenNative={openNativeDisclosure}
    />,
    portalTarget,
  );
}
