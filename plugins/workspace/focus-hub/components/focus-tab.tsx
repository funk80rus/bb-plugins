import { useMemo, useState } from "react";
import {
  experimental_showErrorToast as showErrorToast,
  useBbNavigate,
  useRpc,
  useSettings,
  type PluginSidebarProject,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { FocusSort, ProjectGroup, rpcContract } from "../server";
import {
  getRootThreads,
  groupProjects,
  mostRecentThreads,
  projectDisplayName,
  sortFocusThreads,
  sortPinnedThreads,
} from "@/lib/sidebar-helpers";
import { ProjectIcon } from "./project-icon";
import { FocusThreadRow, type ProviderEntry } from "./thread-row";

/** How many unpinned threads Focus shows when the limit is on. */
const FOCUS_LIMIT = 10;

const SORT_LABELS: Record<FocusSort, string> = {
  activity: "By last activity",
  created: "By created",
  title: "By title",
};

export function FocusTab({
  threads,
  projects,
  groups,
  projectGroupMap,
  projectIcons,
  hiddenProjectIds,
  removedProjectIds,
  personalGroupCollapsed,
  latestActivityByProject,
  providerById,
  childrenByParentId,
  dockedThreadIds,
  activeThreadId,
  sort,
  nowMs,
  quickCompleteEnabled,
  onSortChange,
  onOpenNewProject,
  onNavigate,
}: {
  threads: readonly PluginSidebarThread[];
  projects: readonly PluginSidebarProject[];
  groups: readonly ProjectGroup[];
  projectGroupMap: Readonly<Record<string, string>>;
  projectIcons: Readonly<Record<string, string>>;
  hiddenProjectIds: readonly string[];
  removedProjectIds: readonly string[];
  personalGroupCollapsed: boolean;
  latestActivityByProject: ReadonlyMap<string, number>;
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  /** Shown at the bottom of the sidebar instead (update checks). */
  dockedThreadIds: ReadonlySet<string>;
  activeThreadId: string | null;
  sort: FocusSort;
  nowMs: number;
  quickCompleteEnabled: boolean;
  onSortChange: (next: FocusSort) => void;
  onOpenNewProject: (groupId: string | null) => void;
  onNavigate: () => void;
}) {
  const navigate = useBbNavigate();
  const rpc = useRpc<typeof rpcContract>();
  const { values: settingsValues } = useSettings();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [cleaning, setCleaning] = useState(false);

  const autoArchiveDays =
    typeof settingsValues?.autoArchiveDays === "number" &&
    settingsValues.autoArchiveDays >= 1
      ? Math.floor(settingsValues.autoArchiveDays)
      : 3;

  const runManualCleanup = async () => {
    if (cleaning) return;
    setCleaning(true);
    try {
      const res = await rpc.call("run_auto_archive");
      if (res.archivedIds.length > 0) {
        toast.success(
          `Archived ${res.archivedIds.length} inactive thread${res.archivedIds.length === 1 ? "" : "s"}`,
        );
      } else {
        toast.info(`No threads inactive for more than ${res.inactiveDays}d`);
      }
    } catch (error) {
      showErrorToast({ error, fallbackMessage: "Could not clean up Focus" });
    } finally {
      setCleaning(false);
    }
  };

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const limited = settingsValues?.focusLimit === true;

  const { pinnedThreads, activeThreads } = useMemo(() => {
    const activeOnly = threads.filter((t) => !t.isArchived && !t.isHidden);
    const roots = getRootThreads(activeOnly);
    const pinned: PluginSidebarThread[] = [];
    const regular: PluginSidebarThread[] = [];
    for (const thread of roots) {
      if (dockedThreadIds.has(thread.id)) continue;
      if (thread.isPinned) pinned.push(thread);
      else regular.push(thread);
    }
    return {
      pinnedThreads: sortPinnedThreads(pinned, sort),
      // Pinned threads don't count; the rest stay reachable in History.
      activeThreads: sortFocusThreads(
        limited ? mostRecentThreads(regular, FOCUS_LIMIT) : regular,
        sort,
      ),
    };
  }, [threads, sort, limited, dockedThreadIds]);

  const groupedForPicker = useMemo(() => {
    const { sections, hiddenProjects } = groupProjects({
      projects,
      groups,
      projectGroupMap,
      hiddenProjectIds,
      removedProjectIds,
      personalGroupCollapsed,
      sort: "activity",
      latestActivityByProject,
    });
    const q = search.trim().toLowerCase();
    const filtered = sections
      .map((section) => ({
        ...section,
        projects: q
          ? section.projects.filter((p) => p.name.toLowerCase().includes(q))
          : section.projects,
      }))
      .filter((section) => section.projects.length > 0);
    const matchedHidden = q
      ? hiddenProjects.filter((p) => p.name.toLowerCase().includes(q))
      : [];
    return { filtered, matchedHidden };
  }, [
    projects,
    groups,
    projectGroupMap,
    hiddenProjectIds,
    removedProjectIds,
    personalGroupCollapsed,
    latestActivityByProject,
    search,
  ]);

  const startThreadInProject = (projectId?: string) => {
    setPickerOpen(false);
    setSearch("");
    navigate.toCompose(
      projectId
        ? { projectId, focusPrompt: true }
        : { focusPrompt: true },
    );
    onNavigate();
  };

  return (
    <div className="flex flex-col">
      {/* Toolbar: sort selector + New thread project picker popover */}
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
            {(Object.keys(SORT_LABELS) as FocusSort[]).map((option) => (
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
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={cleaning}
              onSelect={() => void runManualCleanup()}
            >
              <Icon name="Archive" aria-hidden className="size-3.5" />
              <span>
                {cleaning
                  ? "Archiving…"
                  : `Archive inactive (>${autoArchiveDays}d) now`}
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Popover
          open={pickerOpen}
          onOpenChange={(open) => {
            setPickerOpen(open);
            if (!open) setSearch("");
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              title="New thread"
              aria-label="New thread"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <Icon name="MessageSquarePlus" aria-hidden className="size-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-60 p-0">
            {/* Search projects */}
            <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
              <Icon
                name="Search"
                aria-hidden
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects"
                className="w-full min-w-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
              />
            </div>

            {/* Grouped projects */}
            <div className="max-h-64 overflow-y-auto p-1">
              {groupedForPicker.filtered.length === 0 &&
              groupedForPicker.matchedHidden.length === 0 ? (
                <div className="px-2 py-3 text-center text-xs text-muted-foreground">
                  No matching projects
                </div>
              ) : (
                <>
                  {groupedForPicker.filtered.map((section) => (
                    <div key={section.id} className="mb-1.5 last:mb-0">
                      <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                        {section.name}
                      </div>
                      {section.projects.map((project) => (
                        <button
                          key={project.id}
                          type="button"
                          onClick={() => startThreadInProject(project.id)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                        >
                          <ProjectIcon
                            iconUrl={projectIcons[project.id]}
                            className="size-3.5 shrink-0 text-muted-foreground"
                            imageClassName="size-4"
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {project.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  ))}
                  {groupedForPicker.matchedHidden.length > 0 ? (
                    <div className="mt-1">
                      <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                        Hidden
                      </div>
                      {groupedForPicker.matchedHidden.map((project) => (
                        <button
                          key={project.id}
                          type="button"
                          onClick={() => startThreadInProject(project.id)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                        >
                          <ProjectIcon
                            iconUrl={projectIcons[project.id]}
                            className="size-3.5 shrink-0 opacity-70"
                            imageClassName="size-4 opacity-70"
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {project.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {/* Footer actions */}
            <div className="border-t border-border p-1">
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  setSearch("");
                  onOpenNewProject(null);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <Icon
                  name="FolderPlus"
                  aria-hidden
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <span>New project</span>
              </button>
              <button
                type="button"
                onClick={() => startThreadInProject(undefined)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <Icon
                  name="Zap"
                  aria-hidden
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <span>Don’t work in a project</span>
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Pinned focus threads */}
      {pinnedThreads.length > 0 ? (
        <div className="space-y-0.5">
          {pinnedThreads.map((thread) => (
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
        </div>
      ) : null}

      {/* Divider between pinned and regular active threads */}
      {pinnedThreads.length > 0 && activeThreads.length > 0 ? (
        <div className="my-2 border-t border-sidebar-border/70" />
      ) : null}

      {/* Regular active threads */}
      {activeThreads.length > 0 ? (
        <div className="space-y-0.5">
          {activeThreads.map((thread) => (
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
        </div>
      ) : null}

      {pinnedThreads.length === 0 && activeThreads.length === 0 ? (
        <div className="px-3 py-8 text-center text-xs text-muted-foreground">
          No active threads yet.
        </div>
      ) : null}
    </div>
  );
}
