import type {
  PluginSidebarProject,
  PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { projectDisplayName } from "@/lib/sidebar-helpers";
import { FocusThreadRow, type ProviderEntry } from "./thread-row";

/**
 * The latest check the after-update automation made, as one card stuck to the
 * bottom of the thread list, right above bb's footer with provider usage. It
 * stays inside the list so bb's own footer is left untouched.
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
  if (!thread) return null;
  const project = projects.find((p) => p.id === thread.projectId);

  return (
    <div className="sticky bottom-0 z-10 mt-auto bg-sidebar pt-2">
      <div className="border-t border-sidebar-border/70 pt-2">
        <FocusThreadRow
          thread={thread}
          projectName={projectDisplayName(project)}
          projectIconUrl={projectIcons[thread.projectId]}
          providerById={providerById}
          childrenByParentId={childrenByParentId}
          activeThreadId={activeThreadId}
          nowMs={nowMs}
          quickCompleteEnabled={quickCompleteEnabled}
          onNavigate={onNavigate}
        />
      </div>
    </div>
  );
}
