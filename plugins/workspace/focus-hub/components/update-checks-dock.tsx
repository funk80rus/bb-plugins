import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type {
  PluginSidebarProject,
  PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { projectDisplayName } from "@/lib/sidebar-helpers";
import { FocusThreadRow, type ProviderEntry } from "./thread-row";

const FOOTER_SELECTOR = '[data-sidebar="footer"]';
const HOST_ATTR = "data-focus-hub-update-checks";

/**
 * The latest check the after-update automation made, as one card at the top
 * of the sidebar footer, right above provider usage.
 */
export function UpdateChecksDock({
  thread,
  projects,
  projectIcons,
  providerById,
  childrenByParentId,
  activeThreadId,
  nowMs,
  quickCompleteEnabled,
  onNavigate,
}: {
  thread: PluginSidebarThread | null;
  projects: readonly PluginSidebarProject[];
  projectIcons: Readonly<Record<string, string>>;
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  activeThreadId: string | null;
  nowMs: number;
  quickCompleteEnabled: boolean;
  onNavigate: () => void;
}) {
  const scope = usePortalScopeProps();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const visible = thread !== null;

  useEffect(() => {
    if (!visible) return;
    let current: HTMLDivElement | null = null;

    const sync = () => {
      const footer = document.querySelector<HTMLElement>(FOOTER_SELECTOR);
      if (current?.isConnected && current.parentElement === footer) return;
      current?.remove();
      current = null;
      if (!footer) {
        setHost(null);
        return;
      }
      // The footer is a flex column: the card goes on top, above usage.
      const el = document.createElement("div");
      el.setAttribute(HOST_ATTR, "");
      el.style.minWidth = "0";
      footer.prepend(el);
      current = el;
      setHost(el);
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      current?.remove();
      setHost(null);
    };
  }, [visible]);

  if (!thread || !host) return null;

  const projectById = new Map(projects.map((p) => [p.id, p]));

  return createPortal(
    <div
      {...scope}
      className="min-w-0 overflow-hidden border-t border-sidebar-border/70 pt-2 text-sidebar-foreground"
    >
      <FocusThreadRow
        thread={thread}
        projectName={projectDisplayName(projectById.get(thread.projectId))}
        projectIconUrl={projectIcons[thread.projectId]}
        providerById={providerById}
        childrenByParentId={childrenByParentId}
        activeThreadId={activeThreadId}
        nowMs={nowMs}
        quickCompleteEnabled={quickCompleteEnabled}
        onNavigate={onNavigate}
      />
    </div>,
    host,
  );
}
