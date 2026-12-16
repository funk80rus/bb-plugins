import { useEffect, useState } from "react";
import {
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadActionsMenu as ThreadActionsMenu,
  useBbNavigate,
  useRpc,
  useSettings,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import type { Mode, rpcContract } from "../server";
import { NEW_SESSION, sessionId } from "@/components/chat-page";
import { ChatIcon, ResearchIcon } from "@/components/icons";
import { Icon } from "@/components/ui/icon";
import { useChatTree, type ChatTree } from "@/lib/chat-tree";
import { useSidebarFooter } from "@/lib/sidebar-footer";
import { cn } from "@/lib/utils";

const rowClass =
  "flex h-[var(--bb-sidebar-row-height)] w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring max-md:pointer-coarse:h-[var(--bb-sidebar-row-height-coarse)]";

const COLLAPSED = "my-chat:collapsed";

function readCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED) ?? "[]"));
  } catch {
    return new Set();
  }
}

/** Replaces the thread list while Chat is open. */
export function ChatSidebar({ subPath }: { subPath: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const tree = useChatTree();
  useSidebarFooter(useSettings().values?.sidebarFooter === true);
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const active = sessionId(subPath);
  const sessions = tree.sessions.filter((t) => !t.isArchived);
  const ids = sessions
    .slice(0, 200)
    .map((t) => t.id)
    .sort()
    .join(",");
  useEffect(() => {
    if (ids === "") return;
    let current = true;
    void rpc
      .call("modes", { threadIds: ids.split(",") })
      .then((next) => current && setModes(next))
      // Without modes each session shows the chat icon.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [ids, rpc]);
  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    setCollapsed(next);
    localStorage.setItem(COLLAPSED, JSON.stringify([...next]));
  };
  const open = (id: string) =>
    navigate.toPluginPanel("chats", { subPath: `t/${id}` });
  return (
    <nav aria-label="Chat sessions" className="h-full overflow-y-auto px-2 pb-2.5">
      <button
        type="button"
        onClick={() => navigate.toPluginPanel("chats", { subPath: NEW_SESSION })}
        aria-current={active === null ? "page" : undefined}
        className={cn(rowClass, "font-semibold", active === null && "bg-sidebar-accent")}
      >
        <Icon name="Plus" className="size-4 shrink-0" />
        New session
      </button>
      <ul className="mt-2 space-y-0.5">
        {sessions.map((thread) => (
          <Node
            key={thread.id}
            thread={thread}
            mode={modes[thread.id] ?? "chat"}
            tree={tree}
            active={active}
            collapsed={collapsed}
            onToggle={toggle}
            onOpen={open}
          />
        ))}
      </ul>
      {sessions.length === 0 && !tree.loading ? (
        <p className="px-2 py-3 text-xs text-muted-foreground">
          No sessions yet.
        </p>
      ) : null}
    </nav>
  );
}

function busy(thread: PluginSidebarThread): boolean {
  return thread.status !== "idle" && thread.status !== "error";
}

/** What the thread, or anything hidden under it, is doing. */
function state(
  thread: PluginSidebarThread,
  tree: ChatTree,
  withChildren: boolean,
): "asking" | "working" | "failed" | null {
  const all = [thread];
  if (withChildren) {
    for (let i = 0; i < all.length; i++) {
      all.push(...(tree.children.get(all[i]!.id) ?? []));
    }
  }
  if (all.some((t) => t.hasPendingInteraction)) return "asking";
  if (all.some(busy)) return "working";
  return thread.status === "error" ? "failed" : null;
}

const DOT = {
  asking: { label: "Needs your answer", className: "bg-amber-500" },
  working: { label: "Working", className: "animate-pulse bg-sidebar-foreground" },
  failed: { label: "Failed", className: "bg-red-500" },
};

/** A session, or a subsession under it, with its own subsessions. */
function Node({
  thread,
  mode,
  tree,
  active,
  collapsed,
  onToggle,
  onOpen,
}: {
  thread: PluginSidebarThread;
  /** null marks a subsession. */
  mode: Mode | null;
  tree: ChatTree;
  active: string | null;
  collapsed: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const kids = tree.children.get(thread.id) ?? [];
  const open = !collapsed.has(thread.id);
  const now = state(thread, tree, !open);
  const sub = mode === null;
  return (
    <li>
      <ThreadActionsContextMenu thread={thread}>
        <div
          className={cn(
            "group/row relative flex items-center rounded-md hover:bg-sidebar-accent",
            active === thread.id && "bg-sidebar-accent",
          )}
        >
          <a
            href={`/plugins/my-chat/chats/t/${encodeURIComponent(thread.id)}`}
            aria-current={active === thread.id ? "page" : undefined}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onOpen(thread.id);
            }}
            className={cn(rowClass, "flex-1 hover:bg-transparent", sub && "text-[13px]")}
          >
            {sub ? (
              <Icon name="Bot" className="size-3.5 shrink-0 text-muted-foreground" />
            ) : mode === "research" ? (
              <ResearchIcon className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChatIcon className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span
              className={cn(
                "truncate",
                thread.isUnread && "font-semibold",
                thread.isArchived && "text-muted-foreground",
              )}
            >
              {thread.displayTitle}
            </span>
            {now === null ? null : (
              <span
                role="status"
                aria-label={DOT[now].label}
                title={DOT[now].label}
                className={cn("ml-auto size-1.5 shrink-0 rounded-full", DOT[now].className)}
              />
            )}
          </a>
          {kids.length === 0 ? null : (
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} ${kids.length} subsessions of ${thread.displayTitle}`}
              onClick={() => onToggle(thread.id)}
              className="flex h-6 shrink-0 cursor-pointer items-center gap-0.5 rounded px-1 text-xs tabular-nums text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              {kids.length}
              <Icon
                name="ChevronRight"
                className={cn(
                  "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
                  open && "rotate-90",
                )}
              />
            </button>
          )}
          <ThreadActionsMenu
            thread={thread}
            trigger={(props) => (
              <button
                {...props}
                type="button"
                aria-label={`Actions for ${thread.displayTitle}`}
                className={cn(
                  props.className,
                  "mr-1 flex h-6 w-0 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded text-muted-foreground opacity-0 hover:text-foreground focus-visible:w-6 focus-visible:opacity-100 group-hover/row:w-6 group-hover/row:opacity-100 data-[state=open]:w-6 data-[state=open]:opacity-100",
                )}
              >
                ⋯
              </button>
            )}
          />
        </div>
      </ThreadActionsContextMenu>
      {open && kids.length > 0 ? (
        <ul className="ml-4 space-y-0.5 border-l border-border pl-1.5 pt-0.5">
          {kids.map((kid) => (
            <Node
              key={kid.id}
              thread={kid}
              mode={null}
              tree={tree}
              active={active}
              collapsed={collapsed}
              onToggle={onToggle}
              onOpen={onOpen}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
