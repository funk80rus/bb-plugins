import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  experimental_showErrorToast as showErrorToast,
  experimental_useProviders as useProviders,
  experimental_useSidebarThreads as useSidebarThreads,
  useRealtime,
  useRpc,
  useSettings,
  type PluginThreadListProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type {
  FocusSort,
  ProjectGroup,
  ProjectsSort,
  SidebarState,
  SidebarTab,
  rpcContract,
} from "../server";
import {
  buildChildrenMap,
  sortFocusThreads,
  threadActivityTime,
  withoutChatThreads,
} from "@/lib/sidebar-helpers";
import { FocusTab } from "./focus-tab";
import { HistoryTab } from "./history-tab";
import { GroupNameDialog, NewProjectDialog } from "./new-project-dialog";
import { ProjectToolsDialogs, useProjectTools } from "./project-tools";
import { ProjectsTab } from "./projects-tab";
import { SearchButton } from "./search-button";
import { UpdateChecksDock } from "./update-checks-dock";

const DEFAULT_STATE: SidebarState = {
  groups: [],
  projectGroupMap: {},
  projectIcons: {},
  hiddenProjectIds: [],
  removedProjectIds: [],
  expandedProjectIds: [],
  hiddenSectionExpanded: false,
  activeTab: "focus",
  focusSort: "activity",
  projectsSort: "activity",
  personalGroupCollapsed: false,
};

/** How long the newest update check stays as a card. */
const CHECK_CARD_MS = 24 * 60 * 60 * 1000;

const TABS: readonly { id: SidebarTab; label: string }[] = [
  { id: "focus", label: "Focus" },
  { id: "projects", label: "Projects" },
  { id: "history", label: "History" },
];

export function FocusSidebar({
  activeThreadId,
  onNavigate,
}: PluginThreadListProps) {
  const rpc = useRpc<typeof rpcContract>();
  const { values: settingsValues } = useSettings();
  const [state, setState] = useState<SidebarState>(DEFAULT_STATE);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const customIconsEnabled = settingsValues?.customProjectIcons === true;
  const allowRemoveProjects = settingsValues?.allowRemoveProjects === true;
  const quickCompleteEnabled = settingsValues?.quickCompleteButton === true;
  const projectTools = useProjectTools({
    runnerEnabled: settingsValues?.projectRunner === true,
    subprojectsEnabled: settingsValues?.subprojects === true,
    subprojectRunnerEnabled: settingsValues?.subprojectRunner === true,
  });
  const activeProjectIcons = useMemo(
    () => (customIconsEnabled ? state.projectIcons : {}),
    [customIconsEnabled, state.projectIcons],
  );
  const activeRemovedProjectIds = useMemo(
    () => (allowRemoveProjects ? state.removedProjectIds : []),
    [allowRemoveProjects, state.removedProjectIds],
  );

  // Dialogs
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectGroupId, setNewProjectGroupId] = useState<string | null>(
    null,
  );
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [renamingGroup, setRenamingGroup] = useState<ProjectGroup | null>(null);

  const loadState = useCallback(() => {
    rpc
      .call("get_state")
      .then((loaded) => setState(loaded))
      .catch(() => undefined);
  }, [rpc]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  useRealtime("state-changed", loadState);

  // Tick relative timestamps every 30 seconds.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Load active threads always; include archived threads in History and (when quickCompleteEnabled) Projects.
  const lifecycles = useMemo(
    () =>
      state.activeTab === "history" ||
      (state.activeTab === "projects" && quickCompleteEnabled)
        ? (["active", "archived"] as const)
        : (["active"] as const),
    [state.activeTab, quickCompleteEnabled],
  );

  const snapshot = useSidebarThreads({
    experimental_lifecycles: lifecycles,
  });
  const { providers } = useProviders();

  const providerById = useMemo(
    () => new Map(providers.map((p) => [p.id, p])),
    [providers],
  );

  const threads = useMemo(
    () => withoutChatThreads(snapshot.threads),
    [snapshot.threads],
  );

  const childrenByParentId = useMemo(
    () => buildChildrenMap(threads),
    [threads],
  );

  // Threads the after-update automation made. Re-read when a thread appears;
  // the run records its thread only after the script ends, so read once more.
  const [updateCheckIds, setUpdateCheckIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const threadCount = snapshot.threads.length;
  useEffect(() => {
    const load = () =>
      rpc
        .call("update_check_threads")
        .then(({ threadIds }) => setUpdateCheckIds(new Set(threadIds)))
        .catch(() => undefined);
    load();
    const retry = window.setTimeout(load, 20_000);
    return () => window.clearTimeout(retry);
  }, [rpc, threadCount]);

  // Every check stays out of Focus; only the newest one, for a day and until
  // it is archived, shows as a card above provider usage.
  const checkThreads = useMemo(
    () =>
      threads.filter(
        (t) =>
          updateCheckIds.has(t.id) &&
          !t.isArchived &&
          !t.isHidden &&
          !t.isPinned,
      ),
    [threads, updateCheckIds],
  );
  const dockedThreadIds = useMemo(
    () => new Set(checkThreads.map((t) => t.id)),
    [checkThreads],
  );
  const latestCheck = useMemo(() => {
    const newest = sortFocusThreads(checkThreads, "created")[0];
    if (!newest) return null;
    return nowMs - (newest.createdAt ?? 0) < CHECK_CARD_MS ? newest : null;
  }, [checkThreads, nowMs]);

  // Fill the visible part of the sidebar so the update-check card can sit at
  // its bottom even when the list is short.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [fillHeight, setFillHeight] = useState<number | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !latestCheck) {
      setFillHeight(null);
      return;
    }
    let scroller: HTMLElement | null = root.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (!scroller) return;
    const el = scroller;
    const measure = () => {
      const offset =
        root.getBoundingClientRect().top -
        el.getBoundingClientRect().top +
        el.scrollTop;
      setFillHeight(Math.max(0, el.clientHeight - offset));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [latestCheck]);

  const latestActivityByProject = useMemo(() => {
    const map = new Map<string, number>();
    for (const thread of threads) {
      if (thread.isHidden) continue;
      if (thread.isArchived && !quickCompleteEnabled) continue;
      const t = threadActivityTime(thread);
      const prev = map.get(thread.projectId) ?? 0;
      if (t > prev) map.set(thread.projectId, t);
    }
    return map;
  }, [threads, quickCompleteEnabled]);

  const patchState = useCallback(
    (patch: Parameters<typeof rpc.call<"update_state">>[1]) => {
      setState((prev) => ({
        ...prev,
        ...(patch?.activeTab !== undefined ? { activeTab: patch.activeTab } : {}),
        ...(patch?.focusSort !== undefined ? { focusSort: patch.focusSort } : {}),
        ...(patch?.projectsSort !== undefined
          ? { projectsSort: patch.projectsSort }
          : {}),
        ...(patch?.expandedProjectIds !== undefined
          ? { expandedProjectIds: patch.expandedProjectIds }
          : {}),
        ...(patch?.hiddenProjectIds !== undefined
          ? { hiddenProjectIds: patch.hiddenProjectIds }
          : {}),
        ...(patch?.removedProjectIds !== undefined
          ? { removedProjectIds: patch.removedProjectIds }
          : {}),
        ...(patch?.hiddenSectionExpanded !== undefined
          ? { hiddenSectionExpanded: patch.hiddenSectionExpanded }
          : {}),
        ...(patch?.personalGroupCollapsed !== undefined
          ? { personalGroupCollapsed: patch.personalGroupCollapsed }
          : {}),
      }));
      rpc
        .call("update_state", patch)
        .then(setState)
        .catch((error) =>
          showErrorToast({
            error,
            fallbackMessage: "Could not save sidebar preference",
          }),
        );
    },
    [rpc],
  );

  const setTab = (tab: SidebarTab) => patchState({ activeTab: tab });
  const setFocusSort = (focusSort: FocusSort) => patchState({ focusSort });
  const setProjectsSort = (projectsSort: ProjectsSort) =>
    patchState({ projectsSort });

  const toggleProjectExpanded = (projectId: string) => {
    const set = new Set(state.expandedProjectIds);
    if (set.has(projectId)) set.delete(projectId);
    else set.add(projectId);
    patchState({ expandedProjectIds: [...set] });
  };

  const collapseProjects = (projectIds: readonly string[]) => {
    const toRemove = new Set(projectIds);
    patchState({
      expandedProjectIds: state.expandedProjectIds.filter(
        (id) => !toRemove.has(id),
      ),
    });
  };

  const toggleGroupCollapsed = (id: string, collapsed: boolean) => {
    setState((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (g.id === id ? { ...g, collapsed } : g)),
    }));
    rpc
      .call("toggle_group_collapsed", { id, collapsed })
      .then(setState)
      .catch((error) =>
        showErrorToast({ error, fallbackMessage: "Could not update group" }),
      );
  };

  const assignProjectGroup = (projectId: string, groupId: string | null) => {
    rpc
      .call("assign_project_group", { projectId, groupId })
      .then(setState)
      .catch((error) =>
        showErrorToast({ error, fallbackMessage: "Could not move project" }),
      );
  };

  const toggleProjectHidden = (projectId: string, hidden: boolean) => {
    rpc
      .call("toggle_project_hidden", { projectId, hidden })
      .then(setState)
      .catch((error) =>
        showErrorToast({ error, fallbackMessage: "Could not update project" }),
      );
  };

  const restoreProjectToList = (projectId: string) => {
    rpc
      .call("restore_project_to_list", { projectId })
      .then(setState)
      .catch((error) =>
        showErrorToast({ error, fallbackMessage: "Could not restore project" }),
      );
  };

  const removeProjectFromList = (projectId: string, projectName: string) => {
    const previousGroupId = state.projectGroupMap[projectId] ?? null;
    const wasHidden = state.hiddenProjectIds.includes(projectId);
    rpc
      .call("remove_project_from_list", { projectId })
      .then((updated) => {
        setState(updated);
        toast(`Removed "${projectName}" from Projects`, {
          description: "Folder on disk and threads in BB were kept.",
          action: {
            label: "Undo",
            onClick: () => {
              void (async () => {
                try {
                  let restored = await rpc.call("restore_project_to_list", {
                    projectId,
                  });
                  if (previousGroupId) {
                    restored = await rpc.call("assign_project_group", {
                      projectId,
                      groupId: previousGroupId,
                    });
                  }
                  if (wasHidden) {
                    restored = await rpc.call("toggle_project_hidden", {
                      projectId,
                      hidden: true,
                    });
                  }
                  setState(restored);
                } catch (error) {
                  showErrorToast({
                    error,
                    fallbackMessage: "Could not restore project",
                  });
                }
              })();
            },
          },
        });
      })
      .catch((error) =>
        showErrorToast({ error, fallbackMessage: "Could not remove project" }),
      );
  };

  const setProjectIcon = (projectId: string, dataUrl: string | null) => {
    rpc
      .call("set_project_icon", { projectId, dataUrl })
      .then(setState)
      .catch((error) =>
        showErrorToast({
          error,
          fallbackMessage: "Could not update project icon",
        }),
      );
  };

  const deleteGroup = (id: string) => {
    rpc
      .call("delete_group", { id })
      .then(setState)
      .catch((error) =>
        showErrorToast({ error, fallbackMessage: "Could not delete group" }),
      );
  };

  const openNewProject = (groupId: string | null) => {
    setNewProjectGroupId(groupId);
    setNewProjectOpen(true);
  };

  return (
    <div
      ref={rootRef}
      style={fillHeight !== null ? { minHeight: fillHeight } : undefined}
      className="flex min-h-0 flex-col px-2 pb-3 pt-1 text-sidebar-foreground"
    >
      <SearchButton />

      {/* Segmented control: Focus | Projects | History */}
      <div
        role="tablist"
        aria-label="Sidebar views"
        className="sticky top-0 z-20 mb-2 bg-sidebar pb-1 pt-0.5"
      >
        <div className="grid grid-cols-3 rounded-lg bg-sidebar-accent/70 p-0.5">
          {TABS.map((tab) => {
            const active = state.activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(tab.id)}
                className={cn(
                  "h-7 rounded-md px-2 text-xs transition-all outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  active
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "font-normal text-muted-foreground hover:text-sidebar-foreground",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading skeleton */}
      {snapshot.status === "loading" && threads.length === 0 ? (
        <div className="space-y-2 px-1 py-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-11 animate-pulse rounded-lg bg-sidebar-accent/50"
            />
          ))}
        </div>
      ) : state.activeTab === "focus" ? (
        <FocusTab
          threads={threads}
          projects={snapshot.projects}
          groups={state.groups}
          projectGroupMap={state.projectGroupMap}
          projectIcons={activeProjectIcons}
          hiddenProjectIds={state.hiddenProjectIds}
          removedProjectIds={activeRemovedProjectIds}
          personalGroupCollapsed={state.personalGroupCollapsed}
          latestActivityByProject={latestActivityByProject}
          providerById={providerById}
          childrenByParentId={childrenByParentId}
          dockedThreadIds={dockedThreadIds}
          activeThreadId={activeThreadId}
          sort={state.focusSort}
          nowMs={nowMs}
          quickCompleteEnabled={quickCompleteEnabled}
          onSortChange={setFocusSort}
          onOpenNewProject={openNewProject}
          onNavigate={onNavigate}
        />
      ) : state.activeTab === "projects" ? (
        <ProjectsTab
          threads={threads}
          projects={snapshot.projects}
          groups={state.groups}
          projectGroupMap={state.projectGroupMap}
          projectIcons={activeProjectIcons}
          storedProjectIcons={state.projectIcons}
          hiddenProjectIds={state.hiddenProjectIds}
          removedProjectIds={activeRemovedProjectIds}
          allowRemoveProjects={allowRemoveProjects}
          quickCompleteEnabled={quickCompleteEnabled}
          tools={projectTools.tools}
          archived={snapshot.experimental_archived}
          expandedProjectIds={state.expandedProjectIds}
          hiddenSectionExpanded={state.hiddenSectionExpanded}
          personalGroupCollapsed={state.personalGroupCollapsed}
          latestActivityByProject={latestActivityByProject}
          providerById={providerById}
          childrenByParentId={childrenByParentId}
          activeThreadId={activeThreadId}
          sort={state.projectsSort}
          onSortChange={setProjectsSort}
          onToggleProjectExpanded={toggleProjectExpanded}
          onCollapseProjects={collapseProjects}
          onToggleGroupCollapsed={toggleGroupCollapsed}
          onTogglePersonalCollapsed={(collapsed) =>
            patchState({ personalGroupCollapsed: collapsed })
          }
          onOpenNewProject={openNewProject}
          onOpenCreateGroup={() => setCreateGroupOpen(true)}
          onOpenRenameGroup={(group) => setRenamingGroup(group)}
          onDeleteGroup={deleteGroup}
          onAssignProjectGroup={assignProjectGroup}
          onToggleProjectHidden={toggleProjectHidden}
          onRemoveProjectFromList={removeProjectFromList}
          onRestoreProjectToList={restoreProjectToList}
          onSetProjectIcon={setProjectIcon}
          onToggleHiddenSection={(expanded) =>
            patchState({ hiddenSectionExpanded: expanded })
          }
          onNavigate={onNavigate}
        />
      ) : (
        <HistoryTab
          threads={threads}
          projects={snapshot.projects}
          projectIcons={activeProjectIcons}
          archived={snapshot.experimental_archived}
          providerById={providerById}
          childrenByParentId={childrenByParentId}
          activeThreadId={activeThreadId}
          nowMs={nowMs}
          quickCompleteEnabled={quickCompleteEnabled}
          onNavigate={onNavigate}
        />
      )}

      <UpdateChecksDock
        thread={latestCheck}
        projects={snapshot.projects}
        projectIcons={activeProjectIcons}
        providerById={providerById}
        childrenByParentId={childrenByParentId}
        activeThreadId={activeThreadId}
        nowMs={nowMs}
        quickCompleteEnabled={quickCompleteEnabled}
        onNavigate={onNavigate}
      />

      <ProjectToolsDialogs state={projectTools} onNavigate={onNavigate} />

      {/* New project dialog */}
      <NewProjectDialog
        open={newProjectOpen}
        onOpenChange={setNewProjectOpen}
        hosts={snapshot.experimental_hosts ?? []}
        groups={state.groups}
        defaultGroupId={newProjectGroupId}
        onCreated={async (projectId, groupId) => {
          if (groupId) {
            const updated = await rpc.call("assign_project_group", {
              projectId,
              groupId,
            });
            setState(updated);
          }
        }}
      />

      {/* Create group dialog */}
      <GroupNameDialog
        open={createGroupOpen}
        onOpenChange={setCreateGroupOpen}
        title="New project group"
        submitLabel="Create"
        onSubmit={async (name) => {
          const updated = await rpc.call("create_group", { name });
          setState(updated);
        }}
      />

      {/* Rename group dialog */}
      <GroupNameDialog
        open={renamingGroup !== null}
        onOpenChange={(open) => {
          if (!open) setRenamingGroup(null);
        }}
        title="Rename project group"
        initialName={renamingGroup?.name ?? ""}
        submitLabel="Rename"
        onSubmit={async (name) => {
          if (!renamingGroup) return;
          const updated = await rpc.call("rename_group", {
            id: renamingGroup.id,
            name,
          });
          setState(updated);
          setRenamingGroup(null);
        }}
      />
    </div>
  );
}
