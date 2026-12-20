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
 * Threads that the after-update automation made, kept at the bottom of the
 * sidebar right above the footer (provider usage, update button), apart from
 * the other threads.
 */
export function UpdateChecksDock({
  threads,
  projects,
  projectIcons,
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
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  activeThreadId: string | null;
  nowMs: number;
  quickCompleteEnabled: boolean;
  onNavigate: () => void;
}) {
  const scope = usePortalScopeProps();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const visible = threads.length > 0;

  useEffect(() => {
    if (!visible) return;
    let current: HTMLDivElement | null = null;

    const sync = () => {
      const footer = document.querySelector<HTMLElement>(FOOTER_SELECTOR);
      if (current?.isConnected && current.nextElementSibling === footer) return;
      current?.remove();
      current = null;
      if (!footer?.parentElement) {
        setHost(null);
        return;
      }
      const el = document.createElement("div");
      el.setAttribute(HOST_ATTR, "");
      el.style.flexShrink = "0";
      footer.parentElement.insertBefore(el, footer);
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

  if (!visible || !host) return null;

  const projectById = new Map(projects.map((p) => [p.id, p]));

  return createPortal(
    <div
      {...scope}
      className="mx-2 max-h-[40vh] space-y-0.5 overflow-y-auto border-t border-sidebar-border/70 pt-2 text-sidebar-foreground"
    >
      {threads.map((thread) => (
        <FocusThreadRow
          key={thread.id}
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
      ))}
    </div>,
    host,
  );
}
