import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import {
  ThreadTitle,
  experimental_ProviderIcon as ProviderIcon,
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadActionsMenu as ThreadActionsMenu,
  experimental_ThreadStatusGlyph as ThreadStatusGlyph,
  experimental_resolveThreadStatus as resolveThreadStatus,
  experimental_showErrorToast as showErrorToast,
  experimental_useProviders as useProviders,
  experimental_useSidebarThreadSplit as useSidebarThreadSplit,
  experimental_useThreadActions as useThreadActions,
  useBbNavigate,
  useSdk,
  useSidebarThreadDraft,
  useSidebarThreadRowStatus,
  useSidebarThreadShortcut,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { ProjectIcon } from "./project-icon";
import { cn } from "@/lib/utils";
import {
  countDescendants,
  formatRelativeTime,
  threadActivityTime,
} from "@/lib/sidebar-helpers";

export type ProviderEntry = ReturnType<typeof useProviders>["providers"][number];

function StatusOrProviderIcon({
  thread,
  provider,
  hiddenChildren,
  className,
}: {
  thread: PluginSidebarThread;
  provider: ProviderEntry | undefined;
  hiddenChildren: readonly PluginSidebarThread[];
  className?: string;
}) {
  const { hasUnsubmittedDraft } = useSidebarThreadDraft(thread.id);
  const rowStatus = useSidebarThreadRowStatus(thread.id);
  const resolved = resolveThreadStatus({
    thread,
    hiddenThreads: hiddenChildren,
    hasUnsubmittedDraft,
    rowStatus,
  });

  // Unread completed threads get a crisp green check circle (matching screenshots).
  if (resolved.indicator === "unread-success" && !resolved.rowStatus) {
    return (
      <span
        role="img"
        aria-label={resolved.label ?? "Completed"}
        title={resolved.label ?? "Completed"}
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white",
          className,
        )}
      >
        <Icon name="Check" aria-hidden className="size-2.5 stroke-[3]" />
      </span>
    );
  }

  // Active work, waiting for input, errors, or custom plugin status draw bb's glyph.
  const showStatusGlyph =
    resolved.rowStatus !== null ||
    resolved.isWorking ||
    resolved.indicator === "waiting-for-input" ||
    resolved.indicator === "unread-error" ||
    resolved.indicator === "queued-failed" ||
    resolved.indicator === "queued-waiting" ||
    resolved.indicator === "plan-mode" ||
    resolved.indicator === "draft";

  if (showStatusGlyph) {
    return (
      <span
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center",
          className,
        )}
      >
        <ThreadStatusGlyph
          indicator={resolved.indicator}
          rowStatus={resolved.rowStatus}
          size="compact"
        />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={provider?.displayName ?? thread.providerId}
      title={provider?.displayName ?? thread.providerId}
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center",
        className,
      )}
    >
      {provider ? (
        <ProviderIcon
          providerKind="agent"
          provider={provider}
          aria-hidden
          className="size-3.5"
        />
      ) : (
        <span className="size-2 rounded-full bg-muted-foreground/50" />
      )}
    </span>
  );
}

function InlineRenameInput({
  initialValue,
  onCommit,
  onCancel,
}: {
  initialValue: string;
  onCommit: (next: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const commit = () => {
    const trimmed = value.trim();
    if (trimmed && trimmed !== initialValue) {
      onCommit(trimmed);
    } else {
      onCancel();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <input
      ref={inputRef}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      onClick={(e) => e.stopPropagation()}
      className="h-5 w-full min-w-0 rounded border border-ring bg-background px-1 text-[13px] text-foreground outline-none"
    />
  );
}

/**
 * Clean 2-line thread row used in Focus and History tabs.
 * Line 1: [Folder] ProjectName  ([Bot] childCount)        relativeTime (swaps to hover actions)
 * Line 2: ThreadTitle                                     status / provider icon
 * No device/machine name is ever rendered.
 */
export function FocusThreadRow({
  thread,
  projectName,
  projectIconUrl,
  providerById,
  childrenByParentId,
  activeThreadId,
  nowMs,
  quickCompleteEnabled = false,
  onNavigate,
  depth = 0,
}: {
  thread: PluginSidebarThread;
  projectName: string;
  projectIconUrl?: string | null;
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  activeThreadId: string | null;
  nowMs: number;
  quickCompleteEnabled?: boolean;
  onNavigate: () => void;
  depth?: number;
}) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [childrenOpen, setChildrenOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const isActive = activeThreadId === thread.id;
  const directChildren = childrenByParentId.get(thread.id) ?? [];
  const childCount = countDescendants(thread.id, childrenByParentId);
  const provider = providerById.get(thread.providerId);
  const shortcut = useSidebarThreadShortcut(thread.id);
  const { splitProps } = useSidebarThreadSplit(thread.id);
  const [pinAction, archiveAction] = useThreadActions(thread, {
    keys: ["bb--core/pin", "bb--core/archive"],
  });

  const handleOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    if (renaming) {
      event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      navigate.toThread(thread.id, { split: true });
      onNavigate();
      return;
    }
    if (event.button === 0 && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      navigate.toThread(thread.id);
      onNavigate();
    }
  };

  const commitRename = async (nextTitle: string) => {
    setRenaming(false);
    try {
      await sdk.threads.update({ threadId: thread.id, title: nextTitle });
    } catch (error) {
      showErrorToast({ error, fallbackMessage: "Could not rename thread" });
    }
  };

  const relTime = formatRelativeTime(threadActivityTime(thread), nowMs);

  return (
    <div className={cn(depth > 0 && "ml-3 border-l border-sidebar-border/70 pl-1.5")}>
      <ThreadActionsContextMenu
        thread={thread}
        disabled={renaming}
        requestRename={() => setRenaming(true)}
      >
        <div
          className={cn(
            "group/row relative rounded-lg px-2 py-1.5 transition-colors",
            isActive
              ? "bg-sidebar-accent text-sidebar-accent-foreground"
              : "hover:bg-sidebar-accent/60 text-sidebar-foreground",
            thread.isArchived && "opacity-75",
          )}
        >
          <a
            {...splitProps}
            data-sidebar-thread-shortcut-target=""
            data-sidebar-thread-id={thread.id}
            href={thread.href}
            aria-label={thread.displayTitle}
            aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
            onClick={handleOpen}
            className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          />

          {/* Line 1: project + optional child count on left; age / hover controls on right */}
          <div className="pointer-events-none relative flex h-4 items-center gap-1.5 text-[11px] leading-none text-muted-foreground">
            <span className="inline-flex min-w-0 items-center gap-1 truncate">
              <ProjectIcon
                iconUrl={projectIconUrl}
                className="size-3 shrink-0 opacity-70"
                imageClassName="size-3.5"
              />
              <span className="truncate">{projectName}</span>
            </span>

            {childCount > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setChildrenOpen((prev) => !prev);
                }}
                title={
                  childrenOpen
                    ? "Hide sub-threads"
                    : `Show ${childCount} sub-thread${childCount === 1 ? "" : "s"}`
                }
                className={cn(
                  "pointer-events-auto relative z-10 inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[11px] tabular-nums transition-colors hover:bg-sidebar-border/60 hover:text-sidebar-foreground",
                  childrenOpen && "bg-sidebar-border/50 text-sidebar-foreground",
                )}
              >
                <Icon name="Bot" aria-hidden className="size-3 shrink-0 opacity-75" />
                <span>{childCount}</span>
              </button>
            ) : null}

            <span className="flex-1" />

            {/* Relative time (hidden on hover when quick actions show) */}
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 tabular-nums text-[11px] text-muted-foreground/80",
                !menuOpen && "group-hover/row:hidden",
                menuOpen && "hidden",
              )}
            >
              {quickCompleteEnabled && thread.isArchived ? (
                <Icon
                  name="Check"
                  aria-label="Completed"
                  className="size-3 text-emerald-500"
                />
              ) : null}
              <span>{relTime}</span>
            </span>

            {/* Hover quick actions */}
            <div
              className={cn(
                "pointer-events-auto relative z-10 hidden items-center gap-0.5",
                "group-hover/row:flex",
                menuOpen && "flex",
              )}
            >
              {pinAction ? (
                <button
                  type="button"
                  title={pinAction.action.label}
                  aria-label={pinAction.action.label}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void pinAction.action.run();
                  }}
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded hover:bg-sidebar-border/70 hover:text-sidebar-foreground",
                    thread.isPinned && "text-sidebar-foreground",
                  )}
                >
                  <Icon
                    name={thread.isPinned ? "PinOff" : "Pin"}
                    aria-hidden
                    className="size-3"
                  />
                </button>
              ) : null}

              {archiveAction && !thread.isArchived ? (
                <button
                  type="button"
                  title={
                    quickCompleteEnabled
                      ? "Mark as done"
                      : archiveAction.action.label
                  }
                  aria-label={
                    quickCompleteEnabled
                      ? "Mark as done"
                      : archiveAction.action.label
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void archiveAction.action.run();
                  }}
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded transition-colors",
                    quickCompleteEnabled
                      ? "hover:bg-emerald-500/15 hover:text-emerald-500"
                      : "hover:bg-sidebar-border/70 hover:text-sidebar-foreground",
                  )}
                >
                  <Icon
                    name={quickCompleteEnabled ? "Check" : "Archive"}
                    aria-hidden
                    className={quickCompleteEnabled ? "size-3.5" : "size-3"}
                  />
                </button>
              ) : null}

              {quickCompleteEnabled && archiveAction && thread.isArchived ? (
                <button
                  type="button"
                  title="Restore to Focus"
                  aria-label="Restore to Focus"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void archiveAction.action.run();
                  }}
                  className="inline-flex size-5 items-center justify-center rounded transition-colors hover:bg-sidebar-border/70 hover:text-sidebar-foreground"
                >
                  <Icon name="RotateCcw" aria-hidden className="size-3" />
                </button>
              ) : null}

              <ThreadActionsMenu
                thread={thread}
                requestRename={() => setRenaming(true)}
                onOpenChange={setMenuOpen}
                trigger={(triggerProps) => (
                  <button
                    {...triggerProps}
                    type="button"
                    aria-label="Thread actions"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerProps.onClick?.(e);
                    }}
                    className="inline-flex size-5 items-center justify-center rounded hover:bg-sidebar-border/70 hover:text-sidebar-foreground"
                  >
                    <Icon name="MoreHorizontal" aria-hidden className="size-3.5" />
                  </button>
                )}
              />
            </div>
          </div>

          {/* Line 2: thread title on left; shortcut or status/provider icon on right */}
          <div className="pointer-events-none relative mt-1 flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate text-[13px] leading-snug">
              {renaming ? (
                <div className="pointer-events-auto relative z-10">
                  <InlineRenameInput
                    initialValue={thread.title ?? thread.displayTitle}
                    onCommit={commitRename}
                    onCancel={() => setRenaming(false)}
                  />
                </div>
              ) : (
                <span
                  className={cn(
                    "block truncate",
                    thread.isUnread ? "font-medium" : "font-normal",
                  )}
                >
                  <ThreadTitle threadId={thread.id} />
                </span>
              )}
            </div>

            {shortcut ? (
              <kbd className="inline-flex h-4 shrink-0 items-center rounded border border-sidebar-border bg-sidebar-accent px-1 font-mono text-[10px] text-sidebar-foreground">
                {shortcut.label}
              </kbd>
            ) : (
              <StatusOrProviderIcon
                thread={thread}
                provider={provider}
                hiddenChildren={childrenOpen ? [] : directChildren}
              />
            )}
          </div>
        </div>
      </ThreadActionsContextMenu>

      {childrenOpen && directChildren.length > 0 ? (
        <div className="mt-0.5 space-y-0.5">
          {directChildren.map((child) => (
            <FocusThreadRow
              key={child.id}
              thread={child}
              projectName={projectName}
              projectIconUrl={projectIconUrl}
              providerById={providerById}
              childrenByParentId={childrenByParentId}
              activeThreadId={activeThreadId}
              nowMs={nowMs}
              quickCompleteEnabled={quickCompleteEnabled}
              onNavigate={onNavigate}
              depth={depth + 1}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Compact 1-line thread row used inside expanded Projects (matching Screenshot 4).
 * [Status/ProviderIcon]  ThreadTitle                      [> if has children]
 */
export function ProjectThreadRow({
  thread,
  providerById,
  childrenByParentId,
  activeThreadId,
  quickCompleteEnabled = false,
  onNavigate,
  depth = 0,
}: {
  thread: PluginSidebarThread;
  providerById: ReadonlyMap<string, ProviderEntry>;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  activeThreadId: string | null;
  quickCompleteEnabled?: boolean;
  onNavigate: () => void;
  depth?: number;
}) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [childrenOpen, setChildrenOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const isActive = activeThreadId === thread.id;
  const directChildren = childrenByParentId.get(thread.id) ?? [];
  const provider = providerById.get(thread.providerId);
  const shortcut = useSidebarThreadShortcut(thread.id);
  const { splitProps } = useSidebarThreadSplit(thread.id);
  const [archiveAction] = useThreadActions(thread, {
    keys: ["bb--core/archive"],
  });

  const handleOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    if (renaming) {
      event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      navigate.toThread(thread.id, { split: true });
      onNavigate();
      return;
    }
    if (event.button === 0 && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      navigate.toThread(thread.id);
      onNavigate();
    }
  };

  const commitRename = async (nextTitle: string) => {
    setRenaming(false);
    try {
      await sdk.threads.update({ threadId: thread.id, title: nextTitle });
    } catch (error) {
      showErrorToast({ error, fallbackMessage: "Could not rename thread" });
    }
  };

  return (
    <div className={cn(depth > 0 && "ml-3 border-l border-sidebar-border/70 pl-1.5")}>
      <ThreadActionsContextMenu
        thread={thread}
        disabled={renaming}
        requestRename={() => setRenaming(true)}
      >
        <div
          className={cn(
            "group/prow relative flex h-7 items-center gap-2 rounded-md px-1.5 text-[12.5px] transition-colors",
            isActive
              ? "bg-sidebar-accent text-sidebar-accent-foreground"
              : "text-sidebar-foreground hover:bg-sidebar-accent/60",
            thread.isArchived && "opacity-70",
          )}
        >
          <a
            {...splitProps}
            data-sidebar-thread-shortcut-target=""
            data-sidebar-thread-id={thread.id}
            href={thread.href}
            aria-label={thread.displayTitle}
            aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
            onClick={handleOpen}
            className="absolute inset-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          />

          {quickCompleteEnabled && thread.isArchived ? (
            <span
              role="img"
              aria-label="Completed"
              title="Completed"
              className="pointer-events-none relative inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500"
            >
              <Icon name="Check" aria-hidden className="size-2.5 stroke-[2.5]" />
            </span>
          ) : (
            <StatusOrProviderIcon
              thread={thread}
              provider={provider}
              hiddenChildren={childrenOpen ? [] : directChildren}
              className="pointer-events-none relative"
            />
          )}

          <div className="pointer-events-none relative min-w-0 flex-1 truncate">
            {renaming ? (
              <div className="pointer-events-auto relative z-10">
                <InlineRenameInput
                  initialValue={thread.title ?? thread.displayTitle}
                  onCommit={commitRename}
                  onCancel={() => setRenaming(false)}
                />
              </div>
            ) : (
              <span
                className={cn(
                  "block truncate",
                  thread.isUnread ? "font-medium" : "font-normal",
                )}
              >
                <ThreadTitle threadId={thread.id} />
              </span>
            )}
          </div>

          <div className="relative z-10 flex shrink-0 items-center gap-0.5">
            {shortcut ? (
              <kbd className="inline-flex h-4 shrink-0 items-center rounded border border-sidebar-border bg-sidebar-accent px-1 font-mono text-[10px] text-sidebar-foreground">
                {shortcut.label}
              </kbd>
            ) : null}

            <div
              className={cn(
                "hidden items-center gap-0.5 group-hover/prow:flex",
                menuOpen && "flex",
              )}
            >
              {quickCompleteEnabled && archiveAction && !thread.isArchived ? (
                <button
                  type="button"
                  title="Mark as done"
                  aria-label="Mark as done"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void archiveAction.action.run();
                  }}
                  className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-emerald-500/15 hover:text-emerald-500"
                >
                  <Icon name="Check" aria-hidden className="size-3.5" />
                </button>
              ) : null}

              {quickCompleteEnabled && archiveAction && thread.isArchived ? (
                <button
                  type="button"
                  title="Restore to Focus"
                  aria-label="Restore to Focus"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void archiveAction.action.run();
                  }}
                  className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-sidebar-border/70 hover:text-sidebar-foreground"
                >
                  <Icon name="RotateCcw" aria-hidden className="size-3" />
                </button>
              ) : null}

              <ThreadActionsMenu
                thread={thread}
                requestRename={() => setRenaming(true)}
                onOpenChange={setMenuOpen}
                trigger={(triggerProps) => (
                  <button
                    {...triggerProps}
                    type="button"
                    aria-label="Thread actions"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerProps.onClick?.(e);
                    }}
                    className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-border/70 hover:text-sidebar-foreground"
                  >
                    <Icon name="MoreHorizontal" aria-hidden className="size-3.5" />
                  </button>
                )}
              />
            </div>

            {directChildren.length > 0 ? (
              <button
                type="button"
                aria-label={childrenOpen ? "Collapse sub-threads" : "Expand sub-threads"}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setChildrenOpen((prev) => !prev);
                }}
                className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-border/70 hover:text-sidebar-foreground"
              >
                <Icon
                  name={childrenOpen ? "ChevronDown" : "ChevronRight"}
                  aria-hidden
                  className="size-3.5"
                />
              </button>
            ) : null}
          </div>
        </div>
      </ThreadActionsContextMenu>

      {childrenOpen && directChildren.length > 0 ? (
        <div className="mt-0.5 space-y-0.5">
          {directChildren.map((child) => (
            <ProjectThreadRow
              key={child.id}
              thread={child}
              providerById={providerById}
              childrenByParentId={childrenByParentId}
              activeThreadId={activeThreadId}
              quickCompleteEnabled={quickCompleteEnabled}
              onNavigate={onNavigate}
              depth={depth + 1}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
