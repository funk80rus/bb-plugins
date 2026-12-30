import { useMemo, useRef, useState } from "react";
import {
  experimental_showErrorToast as showErrorToast,
  useBbNavigate,
  type PluginSidebarProject,
  type PluginSidebarThread,
  type PluginSidebarThreadsState,
} from "@get-bb/plugin-sdk/app";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { ProjectGroup, ProjectsSort } from "../server";
import { RunControl, isRunning, type ProjectTools } from "./project-tools";
import {
  PERSONAL_GROUP_ID,
  getRootThreads,
  groupProjects,
  threadActivityTime,
} from "@/lib/sidebar-helpers";
import { ProjectIcon, imageFileToDataUrl } from "./project-icon";
import { ProjectThreadRow, type ProviderEntry } from "./thread-row";

const PROJECT_THREAD_PREVIEW = 5;

const SORT_LABELS: Record<ProjectsSort, string> = {
  activity: "By last activity",
  name: "By name",
};

function ProjectFolderRow({
  project,
  iconUrl,
  hasStoredIcon,
  threads,
  expanded,
  isHidden,
  groups,
  currentGroupId,
  providerById,
  childrenByParentId,
  activeThreadId,
  quickCompleteEnabled,
  tools,
  onToggleExpand,
  onAssignGroup,
  onToggleHidden,
  onRemoveFromList,
  onSetIcon,
  onNavigate,
}: {
  project: PluginSidebarProject;
  iconUrl?: string | null;
  hasStoredIcon: boolean;
  threads: readonly PluginSidebarThread[];
  expanded: boolean;
  isHidden: boolean;
  groups: readonly ProjectGroup[];
  currentGroupId: string | null;
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  activeThreadId: string | null;
  quickCompleteEnabled: boolean;
  tools: ProjectTools;
  onToggleExpand: () => void;
  onAssignGroup: (groupId: string | null) => void;
  onToggleHidden: (hidden: boolean) => void;
  onRemoveFromList?: () => void;
  onSetIcon: (dataUrl: string | null) => void;
  onNavigate: () => void;
}) {
  const navigate = useBbNavigate();
  const [showAll, setShowAll] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const visibleThreads = showAll
    ? threads
    : threads.slice(0, PROJECT_THREAD_PREVIEW);
  const hasMore = threads.length > PROJECT_THREAD_PREVIEW;

  // The personal project is not a folder of code.
  const runnable = tools.runnerEnabled && !project.isPersonal;
  const hasSubprojects = tools.subprojectsEnabled && !project.isPersonal;
  const projectRun = tools.runs[project.id];

  const handleIconFileSelected = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await imageFileToDataUrl(file);
      onSetIcon(dataUrl);
    } catch (error) {
      showErrorToast({ error, fallbackMessage: "Could not set project icon" });
    }
  };

  return (
    <div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          void handleIconFileSelected(file);
        }}
      />
      <div
        data-project-id={project.id}
        className={cn(
          "group/proj flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[13px] transition-colors hover:bg-sidebar-accent/60",
          isHidden ? "text-muted-foreground" : "text-sidebar-foreground",
        )}
      >
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ProjectIcon
            iconUrl={iconUrl}
            open={expanded}
            className="size-3.5 shrink-0 text-muted-foreground"
            imageClassName="size-4"
          />
          <span className="min-w-0 flex-1 truncate">{project.name}</span>
        </button>

        <div
          className={cn(
            "hidden shrink-0 items-center gap-0.5 group-hover/proj:flex",
            // No hover on a phone, and the menu is the only way to these tools.
            (runnable || hasSubprojects) && "[@media(hover:none)]:flex",
            menuOpen && "flex",
          )}
        >
          <button
            type="button"
            title={`New thread in ${project.name}`}
            aria-label={`New thread in ${project.name}`}
            onClick={() => {
              navigate.toCompose({ projectId: project.id, focusPrompt: true });
              onNavigate();
            }}
            className="inline-flex size-5 [@media(hover:none)]:size-7 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-border/70 hover:text-sidebar-foreground"
          >
            <Icon name="Plus" aria-hidden className="size-3.5" />
          </button>

          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`${project.name} actions`}
                className="inline-flex size-5 [@media(hover:none)]:size-7 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-border/70 hover:text-sidebar-foreground"
              >
                <Icon name="MoreHorizontal" aria-hidden className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  navigate.toCompose({
                    projectId: project.id,
                    focusPrompt: true,
                  });
                  onNavigate();
                }}
              >
                <Icon name="MessageSquarePlus" aria-hidden className="size-3.5" />
                <span>New thread</span>
              </DropdownMenuItem>

              {runnable ? (
                <DropdownMenuItem onSelect={() => tools.onEditRun(project)}>
                  <Icon name="Play" aria-hidden className="size-3.5" />
                  <span>Run settings…</span>
                </DropdownMenuItem>
              ) : null}
              {projectRun?.run && (runnable || isRunning(projectRun)) ? (
                <DropdownMenuItem onSelect={() => tools.onShowOutput(project)}>
                  <Icon name="Terminal" aria-hidden className="size-3.5" />
                  <span>Run output</span>
                </DropdownMenuItem>
              ) : null}
              {hasSubprojects ? (
                <DropdownMenuItem
                  onSelect={() => tools.onShowSubprojects(project)}
                >
                  <Icon name="GitBranch" aria-hidden className="size-3.5" />
                  <span>Subprojects…</span>
                </DropdownMenuItem>
              ) : null}

              {groups.length > 0 ? (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Icon name="Layers" aria-hidden className="size-3.5" />
                    <span className="flex-1">Move to group</span>
                    <Icon name="ChevronRight" aria-hidden className="size-3" />
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem
                      onSelect={() => onAssignGroup(null)}
                      className="justify-between"
                    >
                      <span>Personal</span>
                      {currentGroupId === null ? (
                        <Icon name="Check" aria-hidden className="size-3.5" />
                      ) : null}
                    </DropdownMenuItem>
                    {groups.map((group) => (
                      <DropdownMenuItem
                        key={group.id}
                        onSelect={() => onAssignGroup(group.id)}
                        className="justify-between"
                      >
                        <span className="truncate">{group.name}</span>
                        {currentGroupId === group.id ? (
                          <Icon name="Check" aria-hidden className="size-3.5" />
                        ) : null}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ) : null}

              <DropdownMenuItem onSelect={() => onToggleHidden(!isHidden)}>
                <Icon
                  name={isHidden ? "Eye" : "EyeOff"}
                  aria-hidden
                  className="size-3.5"
                />
                <span>{isHidden ? "Show project" : "Hide project"}</span>
              </DropdownMenuItem>

              <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                <Icon name="Image" aria-hidden className="size-3.5" />
                <span>{hasStoredIcon ? "Change icon…" : "Set icon…"}</span>
              </DropdownMenuItem>

              {hasStoredIcon ? (
                <DropdownMenuItem onSelect={() => onSetIcon(null)}>
                  <Icon name="RotateCcw" aria-hidden className="size-3.5" />
                  <span>Reset icon</span>
                </DropdownMenuItem>
              ) : null}

              {!project.isPersonal ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => {
                      navigate.toProject(project.id);
                      onNavigate();
                    }}
                  >
                    <Icon name="ExternalLink" aria-hidden className="size-3.5" />
                    <span>Open project</span>
                  </DropdownMenuItem>
                </>
              ) : null}

              {onRemoveFromList ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    destructive
                    onSelect={onRemoveFromList}
                  >
                    <Icon name="Trash2" aria-hidden className="size-3.5" />
                    <span>Remove from list</span>
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Last, so ■ stays in place when the hover buttons appear. */}
        <RunControl project={project} tools={tools} forceVisible={menuOpen} />
      </div>

      {expanded ? (
        <div className="ml-3 mt-0.5 space-y-0.5 border-l border-sidebar-border/80 pl-2">
          {visibleThreads.length === 0 ? (
            <div className="flex items-center justify-between px-1.5 py-1 text-xs text-muted-foreground">
              <span>{quickCompleteEnabled ? "No threads" : "No active threads"}</span>
              <button
                type="button"
                onClick={() => {
                  navigate.toCompose({
                    projectId: project.id,
                    focusPrompt: true,
                  });
                  onNavigate();
                }}
                className="text-sidebar-foreground hover:underline"
              >
                New
              </button>
            </div>
          ) : (
            <>
              {visibleThreads.map((thread) => (
                <ProjectThreadRow
                  key={thread.id}
                  thread={thread}
                  providerById={providerById}
                  childrenByParentId={childrenByParentId}
                  activeThreadId={activeThreadId}
                  quickCompleteEnabled={quickCompleteEnabled}
                  onNavigate={onNavigate}
                />
              ))}
              {hasMore ? (
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className="block w-full rounded-md px-1.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                >
                  {showAll
                    ? "Show fewer threads"
                    : `View all threads (${threads.length})`}
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ProjectsTab({
  threads,
  projects,
  groups,
  projectGroupMap,
  projectIcons,
  storedProjectIcons,
  hiddenProjectIds,
  removedProjectIds,
  allowRemoveProjects,
  quickCompleteEnabled,
  tools,
  archived,
  expandedProjectIds,
  hiddenSectionExpanded,
  personalGroupCollapsed,
  latestActivityByProject,
  providerById,
  childrenByParentId,
  activeThreadId,
  sort,
  onSortChange,
  onToggleProjectExpanded,
  onCollapseProjects,
  onToggleGroupCollapsed,
  onTogglePersonalCollapsed,
  onOpenNewProject,
  onOpenCreateGroup,
  onOpenRenameGroup,
  onDeleteGroup,
  onAssignProjectGroup,
  onToggleProjectHidden,
  onRemoveProjectFromList,
  onRestoreProjectToList,
  onSetProjectIcon,
  onToggleHiddenSection,
  onNavigate,
}: {
  threads: readonly PluginSidebarThread[];
  projects: readonly PluginSidebarProject[];
  groups: readonly ProjectGroup[];
  projectGroupMap: Readonly<Record<string, string>>;
  projectIcons: Readonly<Record<string, string>>;
  storedProjectIcons: Readonly<Record<string, string>>;
  hiddenProjectIds: readonly string[];
  removedProjectIds: readonly string[];
  allowRemoveProjects: boolean;
  quickCompleteEnabled: boolean;
  tools: ProjectTools;
  archived: PluginSidebarThreadsState["experimental_archived"];
  expandedProjectIds: readonly string[];
  hiddenSectionExpanded: boolean;
  personalGroupCollapsed: boolean;
  latestActivityByProject: ReadonlyMap<string, number>;
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  activeThreadId: string | null;
  sort: ProjectsSort;
  onSortChange: (next: ProjectsSort) => void;
  onToggleProjectExpanded: (projectId: string) => void;
  onCollapseProjects: (projectIds: readonly string[]) => void;
  onToggleGroupCollapsed: (groupId: string, collapsed: boolean) => void;
  onTogglePersonalCollapsed: (collapsed: boolean) => void;
  onOpenNewProject: (groupId: string | null) => void;
  onOpenCreateGroup: () => void;
  onOpenRenameGroup: (group: ProjectGroup) => void;
  onDeleteGroup: (groupId: string) => void;
  onAssignProjectGroup: (projectId: string, groupId: string | null) => void;
  onToggleProjectHidden: (projectId: string, hidden: boolean) => void;
  onRemoveProjectFromList: (projectId: string, projectName: string) => void;
  onRestoreProjectToList: (projectId: string) => void;
  onSetProjectIcon: (projectId: string, dataUrl: string | null) => void;
  onToggleHiddenSection: (expanded: boolean) => void;
  onNavigate: () => void;
}) {
  const expandedSet = useMemo(
    () => new Set(expandedProjectIds),
    [expandedProjectIds],
  );

  const threadsByProject = useMemo(() => {
    const visible = threads.filter(
      (t) => !t.isHidden && (quickCompleteEnabled || !t.isArchived),
    );
    const roots = getRootThreads(visible);
    const map = new Map<string, PluginSidebarThread[]>();
    for (const thread of roots) {
      const list = map.get(thread.projectId) ?? [];
      list.push(thread);
      map.set(thread.projectId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => threadActivityTime(b) - threadActivityTime(a));
    }
    return map;
  }, [threads, quickCompleteEnabled]);

  const { sections, hiddenProjects, removedProjects } = useMemo(
    () =>
      groupProjects({
        projects,
        groups,
        projectGroupMap,
        hiddenProjectIds,
        removedProjectIds,
        personalGroupCollapsed,
        sort,
        latestActivityByProject,
      }),
    [
      projects,
      groups,
      projectGroupMap,
      hiddenProjectIds,
      removedProjectIds,
      personalGroupCollapsed,
      sort,
      latestActivityByProject,
    ],
  );

  return (
    <div className="flex flex-col">
      {/* Toolbar: sort + New project + New group */}
      <div className="mb-1.5 flex items-center justify-between gap-1 px-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <Icon name="ArrowUpDown" aria-hidden className="size-3.5" />
              <span>{SORT_LABELS[sort]}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {(Object.keys(SORT_LABELS) as ProjectsSort[]).map((option) => (
              <DropdownMenuItem
                key={option}
                onSelect={() => onSortChange(option)}
                className="justify-between"
              >
                <span>{SORT_LABELS[option]}</span>
                {sort === option ? (
                  <Icon name="Check" aria-hidden className="size-3.5" />
                ) : null}
              </DropdownMenuItem>
            ))}
            {allowRemoveProjects && removedProjects.length > 0 ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Icon name="RotateCcw" aria-hidden className="size-3.5" />
                    <span className="flex-1">
                      Restore removed ({removedProjects.length})
                    </span>
                    <Icon name="ChevronRight" aria-hidden className="size-3" />
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {removedProjects.map((project) => (
                      <DropdownMenuItem
                        key={project.id}
                        onSelect={() => onRestoreProjectToList(project.id)}
                      >
                        <ProjectIcon
                          iconUrl={projectIcons[project.id]}
                          className="size-3.5 shrink-0 text-muted-foreground"
                          imageClassName="size-4"
                        />
                        <span className="truncate">{project.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="New project"
            aria-label="New project"
            onClick={() => onOpenNewProject(null)}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <Icon name="FolderPlus" aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            title="New project group"
            aria-label="New project group"
            onClick={onOpenCreateGroup}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <Icon name="Layers" aria-hidden className="size-4" />
          </button>
        </div>
      </div>

      {/* Grouped project sections */}
      <div className="space-y-3">
        {sections.map((section, idx) => {
          const customGroup = section.isBuiltinPersonal
            ? null
            : groups.find((g) => g.id === section.id) ?? null;
          const anyExpandedInGroup = section.projects.some((p) =>
            expandedSet.has(p.id),
          );

          return (
            <div
              key={section.id}
              className={cn(
                idx > 0 && "border-t border-sidebar-border/60 pt-2.5",
              )}
            >
              <div className="group/grp mb-1 flex h-6 items-center gap-1 px-1.5">
                <button
                  type="button"
                  onClick={() =>
                    section.isBuiltinPersonal
                      ? onTogglePersonalCollapsed(!section.collapsed)
                      : onToggleGroupCollapsed(section.id, !section.collapsed)
                  }
                  className="flex min-w-0 flex-1 items-center gap-1 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-sidebar-foreground"
                >
                  <span className="truncate">{section.name}</span>
                  <Icon
                    name={section.collapsed ? "ChevronRight" : "ChevronDown"}
                    aria-hidden
                    className="size-3 shrink-0 opacity-70"
                  />
                </button>

                <div className="hidden shrink-0 items-center gap-0.5 group-hover/grp:flex">
                  {anyExpandedInGroup ? (
                    <button
                      type="button"
                      title="Collapse all projects in group"
                      aria-label="Collapse all projects in group"
                      onClick={() =>
                        onCollapseProjects(section.projects.map((p) => p.id))
                      }
                      className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                    >
                      <Icon name="ChevronsDownUp" aria-hidden className="size-3.5" />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    title={`New project in ${section.name}`}
                    aria-label={`New project in ${section.name}`}
                    onClick={() =>
                      onOpenNewProject(
                        section.isBuiltinPersonal ? null : section.id,
                      )
                    }
                    className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                  >
                    <Icon name="FolderPlus" aria-hidden className="size-3.5" />
                  </button>

                  {customGroup ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`${section.name} group actions`}
                          className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        >
                          <Icon
                            name="MoreHorizontal"
                            aria-hidden
                            className="size-3.5"
                          />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => onOpenRenameGroup(customGroup)}
                        >
                          <Icon name="Pencil" aria-hidden className="size-3.5" />
                          <span>Rename group</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          destructive
                          onSelect={() => onDeleteGroup(customGroup.id)}
                        >
                          <Icon name="Trash2" aria-hidden className="size-3.5" />
                          <span>Delete group</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </div>
              </div>

              {!section.collapsed ? (
                <div className="space-y-0.5">
                  {section.projects.length === 0 ? (
                    <div className="px-2 py-1 text-xs text-muted-foreground/70">
                      No projects in this group
                    </div>
                  ) : (
                    section.projects.map((project) => (
                      <ProjectFolderRow
                        key={project.id}
                        project={project}
                        iconUrl={projectIcons[project.id]}
                        hasStoredIcon={Boolean(storedProjectIcons[project.id])}
                        threads={threadsByProject.get(project.id) ?? []}
                        expanded={expandedSet.has(project.id)}
                        isHidden={false}
                        groups={groups}
                        currentGroupId={
                          section.id === PERSONAL_GROUP_ID ? null : section.id
                        }
                        providerById={providerById}
                        childrenByParentId={childrenByParentId}
                        activeThreadId={activeThreadId}
                        quickCompleteEnabled={quickCompleteEnabled}
                        tools={tools}
                        onToggleExpand={() =>
                          onToggleProjectExpanded(project.id)
                        }
                        onAssignGroup={(groupId) =>
                          onAssignProjectGroup(project.id, groupId)
                        }
                        onToggleHidden={(hidden) =>
                          onToggleProjectHidden(project.id, hidden)
                        }
                        onRemoveFromList={
                          allowRemoveProjects
                            ? () =>
                                onRemoveProjectFromList(
                                  project.id,
                                  project.name,
                                )
                            : undefined
                        }
                        onSetIcon={(dataUrl) =>
                          onSetProjectIcon(project.id, dataUrl)
                        }
                        onNavigate={onNavigate}
                      />
                    ))
                  )}
                </div>
              ) : null}
            </div>
          );
        })}

        {/* Hidden projects section */}
        {hiddenProjects.length > 0 ? (
          <div className="border-t border-sidebar-border/60 pt-2.5">
            <button
              type="button"
              onClick={() => onToggleHiddenSection(!hiddenSectionExpanded)}
              className="flex h-6 w-full items-center gap-1 px-1.5 text-left text-xs text-muted-foreground transition-colors hover:text-sidebar-foreground"
            >
              <span>Hidden · {hiddenProjects.length}</span>
              <Icon
                name={hiddenSectionExpanded ? "ChevronDown" : "ChevronRight"}
                aria-hidden
                className="size-3 shrink-0 opacity-70"
              />
            </button>

            {hiddenSectionExpanded ? (
              <div className="mt-1 space-y-0.5">
                {hiddenProjects.map((project) => (
                  <ProjectFolderRow
                    key={project.id}
                    project={project}
                    iconUrl={projectIcons[project.id]}
                    hasStoredIcon={Boolean(storedProjectIcons[project.id])}
                    threads={threadsByProject.get(project.id) ?? []}
                    expanded={expandedSet.has(project.id)}
                    isHidden
                    groups={groups}
                    currentGroupId={projectGroupMap[project.id] ?? null}
                    providerById={providerById}
                    childrenByParentId={childrenByParentId}
                    activeThreadId={activeThreadId}
                    quickCompleteEnabled={quickCompleteEnabled}
                    tools={tools}
                    onToggleExpand={() => onToggleProjectExpanded(project.id)}
                    onAssignGroup={(groupId) =>
                      onAssignProjectGroup(project.id, groupId)
                    }
                    onToggleHidden={(hidden) =>
                      onToggleProjectHidden(project.id, hidden)
                    }
                    onRemoveFromList={
                      allowRemoveProjects
                        ? () =>
                            onRemoveProjectFromList(project.id, project.name)
                        : undefined
                    }
                    onSetIcon={(dataUrl) =>
                      onSetProjectIcon(project.id, dataUrl)
                    }
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {quickCompleteEnabled && archived?.hasNextPage ? (
          <div className="border-t border-sidebar-border/60 pt-2">
            <button
              type="button"
              disabled={archived.isFetchingNextPage}
              onClick={() => void archived.fetchNextPage()}
              className="w-full rounded-md py-1.5 text-center text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground disabled:opacity-50"
            >
              {archived.isFetchingNextPage
                ? "Loading older completed threads…"
                : "Load older completed threads"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
