import { useState, type ReactNode } from "react";
import {
  ThreadTitle,
  experimental_ProviderIcon as ProviderIcon,
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadActionsMenu as ThreadActionsMenu,
  experimental_ThreadStatusGlyph as ThreadStatusGlyph,
  experimental_resolveThreadStatus as resolveThreadStatus,
  experimental_showErrorToast as showErrorToast,
  experimental_useProviders as useProviders,
  experimental_useThreadActions as useThreadActions,
  useSdk,
  useSidebarThreadDraft,
  useSidebarThreadRowStatus,
  useSidebarThreadShortcut,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import type { ChatTree } from "@/lib/chat-tree";
import type { Subagent } from "@/lib/subagents";
import { cn } from "@/lib/utils";

/** "44s", "4h", "1d": the age Home shows on its rows. */
function age(time: number, now: number): string {
  const seconds = Math.max(1, Math.floor((now - time) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  return days < 365
    ? `${Math.floor(days / 30)}mo`
    : `${Math.floor(days / 365)}y`;
}

/** Everything under a thread, at any depth. */
function under(id: string, tree: ChatTree): PluginSidebarThread[] {
  return (tree.children.get(id) ?? []).flatMap((kid) => [
    kid,
    ...under(kid.id, tree),
  ]);
}

/** What the session, or anything hidden under it, is doing; else nothing. */
function Status({
  thread,
  hidden,
  subagents,
}: {
  thread: PluginSidebarThread;
  hidden: readonly PluginSidebarThread[];
  subagents: number;
}) {
  const { hasUnsubmittedDraft } = useSidebarThreadDraft(thread.id);
  const rowStatus = useSidebarThreadRowStatus(thread.id);
  const status = resolveThreadStatus({
    thread,
    hiddenThreads: hidden,
    hasUnsubmittedDraft,
    rowStatus,
  });
  if (status.indicator === "unread-success" && !status.rowStatus) {
    return (
      <span
        role="img"
        aria-label={status.label ?? "Completed"}
        title={status.label ?? "Completed"}
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500"
      >
        <Icon name="Check" aria-hidden className="size-2.5 stroke-[3]" />
      </span>
    );
  }
  const indicator =
    status.indicator === "none" && subagents > 0
      ? "background-agent"
      : status.indicator;
  if (indicator === "none" && !status.rowStatus) return null;
  return (
    <span className="inline-flex size-4 shrink-0 items-center justify-center">
      <ThreadStatusGlyph
        indicator={indicator}
        rowStatus={status.rowStatus}
        size="compact"
      />
    </span>
  );
}

function RenameInput({
  value,
  onDone,
}: {
  value: string;
  /** null leaves the title as it was. */
  onDone: (title: string | null) => void;
}) {
  const [text, setText] = useState(value);
  const commit = () => {
    const title = text.trim();
    onDone(title && title !== value ? title : null);
  };
  return (
    <input
      autoFocus
      value={text}
      aria-label="Session title"
      onFocus={(event) => event.target.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) commit();
        if (event.key === "Escape") onDone(null);
      }}
      className="pointer-events-auto relative z-10 h-5 w-full min-w-0 rounded border border-ring bg-background px-1 text-[13px] text-foreground outline-none"
    />
  );
}

function RowButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex size-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-sidebar-border/70 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        className,
      )}
    >
      {children}
    </button>
  );
}

/**
 * A session drawn like a thread on Home: the agent and the age above the title,
 * with pin, done and the menu in place of the age under the pointer. What it
 * spawned is behind the robot button.
 */
export function SessionRow({
  thread,
  tree,
  subagents,
  active,
  now,
  onOpen,
  depth = 0,
}: {
  thread: PluginSidebarThread;
  tree: ChatTree;
  subagents: ReadonlyMap<string, Subagent[]>;
  active: string | null;
  now: number;
  onOpen: (id: string) => void;
  depth?: number;
}) {
  const sdk = useSdk();
  const { providers } = useProviders();
  const provider = providers.find(({ id }) => id === thread.providerId);
  const kids = tree.children.get(thread.id) ?? [];
  const agents = subagents.get(thread.id) ?? [];
  const below = under(thread.id, tree);
  const count = below.length + agents.length;
  const [opened, setOpened] = useState<boolean | null>(null);
  // Until the user folds it, a session shows the subsession that is open.
  const open = opened ?? below.some(({ id }) => id === active);
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const shortcut = useSidebarThreadShortcut(thread.id);
  const [pin, archive] = useThreadActions(thread, {
    keys: ["bb--core/pin", "bb--core/archive"],
  });
  const rename = async (title: string | null) => {
    setRenaming(false);
    if (title === null) return;
    try {
      await sdk.threads.update({ threadId: thread.id, title });
    } catch (error) {
      showErrorToast({ error, fallbackMessage: "Could not rename session" });
    }
  };
  return (
    <li
      className={cn(
        depth > 0 && "ml-3 border-l border-sidebar-border/70 pl-1.5",
      )}
    >
      <ThreadActionsContextMenu
        thread={thread}
        disabled={renaming}
        requestRename={() => setRenaming(true)}
      >
        <div
          className={cn(
            "group/row relative rounded-lg px-2 py-1.5 transition-colors",
            active === thread.id
              ? "bg-sidebar-accent text-sidebar-accent-foreground"
              : "text-sidebar-foreground hover:bg-sidebar-accent/60",
            thread.isArchived && "opacity-75",
          )}
        >
          <a
            data-sidebar-thread-shortcut-target=""
            data-sidebar-thread-id={thread.id}
            href={`/plugins/my-chat/chats/t/${encodeURIComponent(thread.id)}`}
            aria-label={thread.displayTitle}
            aria-current={active === thread.id ? "page" : undefined}
            aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!renaming) onOpen(thread.id);
            }}
            className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          />
          <div className="pointer-events-none relative flex h-4 items-center gap-1.5 text-[11px] leading-none text-muted-foreground">
            <span className="inline-flex min-w-0 items-center gap-1">
              {provider ? (
                <ProviderIcon
                  providerKind="agent"
                  provider={provider}
                  aria-hidden
                  className="size-3 shrink-0"
                />
              ) : null}
              <span className="truncate leading-4">
                {provider?.displayName ?? thread.providerId}
              </span>
            </span>
            {count > 0 ? (
              <button
                type="button"
                aria-expanded={open}
                title={`${open ? "Hide" : "Show"} ${count} subsession${count === 1 ? "" : "s"} and subagents`}
                aria-label={`${open ? "Hide" : "Show"} ${count} subsessions and subagents of ${thread.displayTitle}`}
                onClick={() => setOpened(!open)}
                className={cn(
                  "pointer-events-auto relative z-10 inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 tabular-nums transition-colors hover:bg-sidebar-border/60 hover:text-sidebar-foreground",
                  open && "bg-sidebar-border/50 text-sidebar-foreground",
                )}
              >
                <Icon
                  name="Bot"
                  aria-hidden
                  className="size-3 shrink-0 opacity-75"
                />
                {count}
              </button>
            ) : null}
            <span className="flex-1" />
            <span
              className={cn(
                "shrink-0 tabular-nums text-muted-foreground/80 group-hover/row:hidden group-has-[button:focus-visible]/row:hidden",
                menuOpen && "hidden",
              )}
            >
              {age(tree.activity.get(thread.id) ?? thread.updatedAt, now)}
            </span>
            <div
              className={cn(
                // Kept in the page for the keyboard; shown under the pointer.
                "pointer-events-auto relative z-10 flex w-0 items-center gap-0.5 overflow-hidden group-hover/row:w-auto group-hover/row:overflow-visible group-has-[button:focus-visible]/row:w-auto group-has-[button:focus-visible]/row:overflow-visible",
                menuOpen && "w-auto overflow-visible",
              )}
            >
              {pin && !thread.isArchived ? (
                <RowButton
                  label={pin.action.label}
                  onClick={() => void pin.action.run()}
                >
                  <Icon
                    name={thread.isPinned ? "PinOff" : "Pin"}
                    aria-hidden
                    className="size-3"
                  />
                </RowButton>
              ) : null}
              {archive ? (
                <RowButton
                  label={thread.isArchived ? "Restore" : "Mark as done"}
                  onClick={() => void archive.action.run()}
                  className={cn(
                    !thread.isArchived &&
                      "hover:bg-emerald-500/15 hover:text-emerald-500",
                  )}
                >
                  <Icon
                    name={thread.isArchived ? "RotateCcw" : "Check"}
                    aria-hidden
                    className={thread.isArchived ? "size-3" : "size-3.5"}
                  />
                </RowButton>
              ) : null}
              <ThreadActionsMenu
                thread={thread}
                requestRename={() => setRenaming(true)}
                onOpenChange={setMenuOpen}
                trigger={(props) => (
                  <button
                    {...props}
                    type="button"
                    aria-label={`Actions for ${thread.displayTitle}`}
                    className="inline-flex size-5 cursor-pointer items-center justify-center rounded hover:bg-sidebar-border/70 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  >
                    <Icon
                      name="MoreHorizontal"
                      aria-hidden
                      className="size-3.5"
                    />
                  </button>
                )}
              />
            </div>
          </div>
          <div className="pointer-events-none relative mt-1 flex items-center gap-2">
            <div
              className={cn(
                "min-w-0 flex-1 truncate text-[13px] leading-snug",
                thread.isUnread && "font-medium",
              )}
            >
              {renaming ? (
                <RenameInput
                  value={thread.title ?? thread.displayTitle}
                  onDone={(title) => void rename(title)}
                />
              ) : (
                <ThreadTitle threadId={thread.id} />
              )}
            </div>
            {shortcut ? (
              <kbd className="inline-flex h-4 shrink-0 items-center rounded border border-sidebar-border bg-sidebar-accent px-1 font-mono text-[10px]">
                {shortcut.label}
              </kbd>
            ) : (
              <Status
                thread={thread}
                hidden={open ? [] : below}
                subagents={
                  open
                    ? 0
                    : [thread, ...below].filter(({ id }) => subagents.has(id))
                        .length
                }
              />
            )}
          </div>
        </div>
      </ThreadActionsContextMenu>
      {open && count > 0 ? (
        <ul className="mt-0.5 space-y-0.5">
          {agents.map((agent) => (
            <li
              key={agent.itemId}
              className="ml-3 border-l border-sidebar-border/70 pl-1.5"
            >
              <button
                type="button"
                onClick={() => onOpen(thread.id)}
                title={`Subagent at work in this session: ${agent.description}`}
                className="flex h-7 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-left text-xs text-muted-foreground hover:bg-sidebar-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <Icon
                  name="UserRound"
                  aria-hidden
                  className="size-3 shrink-0"
                />
                <span className="truncate">{agent.description}</span>
                <span
                  role="status"
                  aria-label={agent.status === "paused" ? "Paused" : "Working"}
                  className={cn(
                    "ml-auto size-1.5 shrink-0 rounded-full",
                    agent.status === "paused"
                      ? "bg-muted-foreground"
                      : "animate-pulse bg-sidebar-foreground",
                  )}
                />
              </button>
            </li>
          ))}
          {kids.map((kid) => (
            <SessionRow
              key={kid.id}
              thread={kid}
              tree={tree}
              subagents={subagents}
              active={active}
              now={now}
              onOpen={onOpen}
              depth={depth + 1}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
