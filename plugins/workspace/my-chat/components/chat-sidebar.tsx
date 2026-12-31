import { useEffect, useState } from "react";
import {
  experimental_showErrorToast as showErrorToast,
  experimental_useSidebarNavigation as useSidebarNavigation,
  useBbNavigate,
  useRpc,
  useSettings,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { Mode, rpcContract } from "../server";
import { NEW_SESSION, pickMode, sessionId } from "@/components/chat-page";
import { SessionRow } from "@/components/session-row";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { useChatTree, type ChatTree } from "@/lib/chat-tree";
import { useSessionModes } from "@/lib/session-modes";
import { useSidebarFooter } from "@/lib/sidebar-footer";
import { useSubagents } from "@/lib/subagents";
import { cn } from "@/lib/utils";

const TABS: readonly { id: Mode; label: string }[] = [
  { id: "chat", label: "Chat" },
  { id: "research", label: "Research" },
];
const LAST_TAB = "my-chat:tab";

const SORT_LABEL = {
  activity: "By last activity",
  created: "By created",
  title: "By title",
};
type Sort = keyof typeof SORT_LABEL;
const LAST_SORT = "my-chat:sort";

/** Done sessions drawn at first, and more on each click. */
const DONE_STEP = 30;

/** bb's own item that opens its thread search. */
const SEARCH = "__bb__/search-threads";

function sorted(
  sessions: readonly PluginSidebarThread[],
  sort: Sort,
  tree: ChatTree,
): PluginSidebarThread[] {
  const latest = (t: PluginSidebarThread) =>
    tree.activity.get(t.id) ?? t.updatedAt;
  return [...sessions].sort((a, b) =>
    sort === "title"
      ? a.displayTitle.localeCompare(b.displayTitle)
      : sort === "created"
        ? b.createdAt - a.createdAt
        : latest(b) - latest(a),
  );
}

/** Pinned sessions follow bb's own pin order unless another sort is picked. */
function sortedPins(
  sessions: readonly PluginSidebarThread[],
  sort: Sort,
  tree: ChatTree,
): PluginSidebarThread[] {
  const list = sorted(sessions, sort, tree);
  if (sort !== "activity") return list;
  return list.sort((a, b) => {
    if (a.pinSortKey === b.pinSortKey) return 0;
    if (a.pinSortKey === null) return 1;
    if (b.pinSortKey === null) return -1;
    return a.pinSortKey < b.pinSortKey ? -1 : 1;
  });
}

/** Replaces the thread list while Chat is open. */
export function ChatSidebar({ subPath }: { subPath: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const navigation = useSidebarNavigation();
  const settings = useSettings().values;
  const tree = useChatTree();
  const subagents = useSubagents([...tree.byId.values()]);
  useSidebarFooter(settings?.sidebarFooter === true);
  const tabs = settings?.sidebarTabs === true;
  const days = Number(settings?.autoArchiveDays ?? 3);
  const active = sessionId(subPath);
  const modeOf = useSessionModes(tree.sessions.map(({ id }) => id));

  const [tab, setTab] = useState<Mode>(() =>
    localStorage.getItem(LAST_TAB) === "research" ? "research" : "chat",
  );
  const showTab = (next: Mode) => {
    setTab(next);
    localStorage.setItem(LAST_TAB, next);
  };
  // Opening a session, from here or from anywhere else, shows its tab.
  let root = active === null ? undefined : tree.byId.get(active);
  while (root?.parentThreadId && tree.byId.has(root.parentThreadId)) {
    root = tree.byId.get(root.parentThreadId);
  }
  const activeMode = root ? modeOf(root.id) : null;
  useEffect(() => {
    if (activeMode !== null) showTab(activeMode);
  }, [active, activeMode]);

  const [sort, setSort] = useState<Sort>(() => {
    const saved = localStorage.getItem(LAST_SORT);
    return saved !== null && saved in SORT_LABEL ? (saved as Sort) : "activity";
  });
  const [doneOpen, setDoneOpen] = useState(false);
  const [doneShown, setDoneShown] = useState(DONE_STEP);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const listed = tabs
    ? tree.sessions.filter(({ id }) => modeOf(id) === tab)
    : tree.sessions;
  const current = listed.filter((t) => !t.isArchived);
  const pinned = sortedPins(
    current.filter((t) => t.isPinned),
    sort,
    tree,
  );
  const rest = sorted(
    current.filter((t) => !t.isPinned),
    sort,
    tree,
  );
  const done = sorted(
    listed.filter((t) => t.isArchived),
    "activity",
    tree,
  );
  const loading =
    tree.loading ||
    (tabs && tree.sessions.some(({ id }) => modeOf(id) === null));

  const open = (id: string) =>
    navigate.toPluginPanel("chats", { subPath: `t/${id}` });
  const archiveInactive = async () => {
    try {
      const { archived, days } = await rpc.call("archiveInactive", {});
      if (archived > 0) {
        toast.success(
          `Marked ${archived} session${archived === 1 ? "" : "s"} as done`,
        );
      } else {
        toast.info(`No sessions inactive for more than ${days}d`);
      }
    } catch (error) {
      showErrorToast({
        error,
        fallbackMessage: "Could not mark inactive sessions as done",
      });
    }
  };
  const search = navigation.items.find(({ id }) => id === SEARCH);
  const rows = (threads: readonly PluginSidebarThread[]) =>
    threads.map((thread) => (
      <SessionRow
        key={thread.id}
        thread={thread}
        tree={tree}
        subagents={subagents}
        active={active}
        now={now}
        onOpen={open}
      />
    ));

  return (
    <nav
      aria-label="Chat sessions"
      className="h-full pb-2.5 text-sidebar-foreground"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            if (tabs) pickMode(tab);
            navigate.toPluginPanel("chats", { subPath: NEW_SESSION });
          }}
          aria-current={active === null ? "page" : undefined}
          className={cn(
            "flex h-[var(--bb-sidebar-row-height)] min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring max-md:pointer-coarse:h-[var(--bb-sidebar-row-height-coarse)]",
            active === null && "bg-sidebar-accent",
          )}
        >
          <Icon
            name="MessageSquarePlus"
            aria-hidden
            className="size-4 shrink-0"
          />
          New session
        </button>
        {settings?.searchButton === true && search ? (
          <button
            type="button"
            title={
              search.shortcut
                ? `${search.label} (${search.shortcut.label})`
                : search.label
            }
            aria-label={search.label}
            aria-keyshortcuts={search.shortcut?.ariaKeyShortcuts}
            onClick={() =>
              navigation.actions.activate(SEARCH, { target: "current" })
            }
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring max-md:pointer-coarse:size-9"
          >
            <Icon name="Search" aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>

      {tabs ? (
        <div
          role="tablist"
          aria-label="Session lists"
          className="sticky top-0 z-20 bg-sidebar pb-1 pt-2"
        >
          <div className="grid grid-cols-2 rounded-lg bg-sidebar-accent/70 p-0.5">
            {TABS.map(({ id, label }) => {
              const elsewhere =
                id !== tab &&
                tree.sessions.some(
                  (t) =>
                    !t.isArchived &&
                    modeOf(t.id) === id &&
                    (t.hasPendingInteraction || t.isUnread),
                );
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={id === tab}
                  onClick={() => showTab(id)}
                  className={cn(
                    "flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs outline-none transition-all focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                    id === tab
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-sidebar-foreground",
                  )}
                >
                  {label}
                  {elsewhere ? (
                    <span
                      role="img"
                      aria-label="Has new messages"
                      title="Has new messages"
                      className="size-1.5 rounded-full bg-emerald-500"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="mb-1.5 mt-1 flex items-center px-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <Icon name="ArrowUpDown" aria-hidden className="size-3.5" />
              {SORT_LABEL[sort]}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {(Object.keys(SORT_LABEL) as Sort[]).map((option) => (
              <DropdownMenuItem
                key={option}
                onSelect={() => {
                  setSort(option);
                  localStorage.setItem(LAST_SORT, option);
                }}
                className="justify-between"
              >
                {SORT_LABEL[option]}
                {option === sort ? (
                  <Icon name="Check" aria-hidden className="size-3.5" />
                ) : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void archiveInactive()}>
              <Icon name="Archive" aria-hidden className="size-3.5" />
              {`Mark inactive (>${days}d) as done now`}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {pinned.length > 0 ? (
        <ul aria-label="Pinned sessions" className="space-y-0.5">
          {rows(pinned)}
        </ul>
      ) : null}
      {pinned.length > 0 && rest.length > 0 ? (
        <div className="my-2 border-t border-sidebar-border/70" />
      ) : null}
      {rest.length > 0 ? (
        <ul aria-label="Sessions" className="space-y-0.5">
          {rows(rest)}
        </ul>
      ) : null}
      {current.length === 0 && !loading ? (
        <p className="px-3 py-8 text-center text-xs text-muted-foreground">
          {tabs && tab === "research"
            ? "No active research yet."
            : "No active sessions yet."}
        </p>
      ) : null}

      {done.length > 0 ? (
        <div className="mt-2 border-t border-sidebar-border/60 pt-1">
          <button
            type="button"
            aria-expanded={doneOpen}
            onClick={() => setDoneOpen(!doneOpen)}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-2 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/40 hover:text-sidebar-foreground"
          >
            Done
            <span className="inline-flex items-center gap-1 tabular-nums">
              {done.length}
              <Icon
                name="ChevronRight"
                aria-hidden
                className={cn(
                  "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
                  doneOpen && "rotate-90",
                )}
              />
            </span>
          </button>
          {doneOpen ? (
            <>
              <ul aria-label="Done sessions" className="space-y-0.5">
                {rows(done.slice(0, doneShown))}
              </ul>
              {done.length > doneShown ? (
                <button
                  type="button"
                  onClick={() => setDoneShown(doneShown + DONE_STEP)}
                  className="w-full cursor-pointer rounded-md py-2 text-center text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                >
                  Show more
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
