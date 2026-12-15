import { useEffect, useState } from "react";
import {
  ThreadChat,
  ThreadTitle,
  experimental_NewThreadComposer as NewThreadComposer,
  experimental_useAppPanel as useAppPanel,
  experimental_useSidebarThreads as useSidebarThreads,
  useBbNavigate,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import type { Mode, rpcContract } from "../server";
import { Greeting } from "@/components/greeting";
import { ChatIcon, ResearchIcon } from "@/components/icons";
import { useChatTree } from "@/lib/chat-tree";
import { cn } from "@/lib/utils";

const MODES = [
  {
    id: "chat",
    label: "Chat",
    icon: ChatIcon,
    placeholder: "Ask anything.",
  },
  {
    id: "research",
    label: "Research",
    icon: ResearchIcon,
    placeholder: "What should I look into?",
  },
] as const;

const LAST_MODE = "my-chat:mode";
const LAST_HOME = "my-chat:home";
/** The session last shown, opened again when the user comes back to Chat. */
const LAST_SESSION = "my-chat:last";
/** The sub-path of an explicit new session, which never resumes. */
export const NEW_SESSION = "new";

// Sessions have their folder, so the composer's pickers for the project and
// the checkout would only mislead.
const HIDE_PLACE_PICKERS = `[data-my-chat-fixed-home] button:is([aria-label^="Project:"], [aria-label="Environment"], [aria-label="Branch"]) { display: none !important; }`;

/**
 * The project sessions run in: "" for the personal folder, null until known.
 * The last answer is remembered so that the composer draws at once.
 */
function useHome(): string | null {
  const rpc = useRpc<typeof rpcContract>();
  const [home, setHome] = useState(() => localStorage.getItem(LAST_HOME));
  useEffect(() => {
    rpc.call("home", {}).then(
      ({ projectId }) => {
        localStorage.setItem(LAST_HOME, projectId ?? "");
        setHome(projectId ?? "");
      },
      // Starting a session reports the reason; the composer stays usable.
      () => setHome((last) => last ?? ""),
    );
  }, []);
  return home;
}

/** `t/<threadId>` is a session; anything else starts a new one. */
export function sessionId(subPath: string): string | null {
  return subPath.startsWith("t/")
    ? decodeURIComponent(subPath.slice(2))
    : null;
}

const CHAT_CANVAS_TAB = {
  id: "canvas",
  context: { kind: "nav-panel" as const, panelId: "chats" },
  availability: "action" as const,
};

export function ChatPage({ subPath }: { subPath: string }) {
  const panel = useAppPanel();
  useEffect(() => {
    const onOpenCanvas = () => {
      panel.openTab({ tab: CHAT_CANVAS_TAB, title: "Canvas" });
    };
    window.addEventListener("bb:my-chat:open-canvas", onOpenCanvas);
    return () =>
      window.removeEventListener("bb:my-chat:open-canvas", onOpenCanvas);
  }, [panel]);

  const threadId = sessionId(subPath);
  useEffect(() => {
    if (threadId !== null) localStorage.setItem(LAST_SESSION, threadId);
  }, [threadId]);
  if (threadId === null)
    return subPath === NEW_SESSION ? <NewSession /> : <ResumeOrNew />;
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <ThreadChat
        key={threadId}
        threadId={threadId}
        permissionPolicy="editable"
        className="min-h-0 flex-1"
      />
    </div>
  );
}

/**
 * Entering Chat (its root) opens the session shown last, while it still
 * exists; otherwise the new-session page.
 */
function ResumeOrNew() {
  const navigate = useBbNavigate();
  const { byId, loading } = useChatTree();
  const last = localStorage.getItem(LAST_SESSION);
  const resume = last !== null && byId.has(last);
  useEffect(() => {
    if (resume)
      navigate.toPluginPanel("chats", { subPath: `t/${last}`, replace: true });
  }, [resume, last, navigate]);
  if (resume || (loading && last !== null)) return null;
  return <NewSession />;
}

function NewSession() {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const { projects } = useSidebarThreads();
  const home = useHome();
  const [mode, setMode] = useState<Mode>(() =>
    localStorage.getItem(LAST_MODE) === "research" ? "research" : "chat",
  );
  const current = MODES.find((item) => item.id === mode)!;
  return (
    <div
      className="h-full min-h-0 flex-1 overflow-y-auto"
      data-my-chat-fixed-home={home ? "" : undefined}
    >
      <style>{HIDE_PLACE_PICKERS}</style>
      <div className="mx-auto box-border flex min-h-full w-full max-w-[760px] flex-col px-4 pb-[calc(var(--ms-tabbar-clearance,0px)+env(safe-area-inset-bottom,0px)+0.75rem)] pt-4 md:justify-center md:pb-[12vh]">
        <div className="flex flex-1 flex-col justify-center md:flex-none">
          <Greeting />
        </div>
        <div
          role="group"
          aria-label="Session mode"
          className="relative mx-auto mb-4 grid grid-cols-2 rounded-full bg-muted p-1 md:rounded-lg"
        >
          {/* The highlight slides to the chosen mode. */}
          <span
            aria-hidden
            className={cn(
              "absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-background shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none md:rounded-md",
              mode === "research" && "translate-x-full",
            )}
          />
          {MODES.map(({ id, label, icon: ModeIcon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === mode}
              onClick={() => {
                setMode(id);
                localStorage.setItem(LAST_MODE, id);
              }}
              className={cn(
                "relative flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-1 text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0 md:rounded-md",
                id === mode
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ModeIcon className="size-4" />
              {label}
            </button>
          ))}
        </div>
        {home !== null && (
          <NewThreadComposer
            layout="document"
            defaultProjectId={home || projects.find((p) => p.isPersonal)?.id}
            placeholder={current.placeholder}
            onSubmit={async (request) => {
              const { threadId } = await rpc.call("start", {
                mode,
                request: request as unknown as Record<string, unknown>,
              });
              navigate.toPluginPanel("chats", { subPath: `t/${threadId}` });
            }}
          />
        )}
        <Sources shown={mode === "research"} />
      </div>
    </div>
  );
}

/**
 * A mock: your own sources will be listed and switched here. It keeps its place
 * in Chat mode too, so switching modes moves nothing above it.
 */
function Sources({ shown }: { shown: boolean }) {
  const chip = "rounded-full border px-3 py-1 text-xs";
  return (
    <div
      className={cn(
        "mt-4 flex flex-wrap items-center gap-2 transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none",
        shown
          ? "opacity-100"
          : "invisible -translate-y-1 opacity-0 max-md:hidden",
      )}
    >
      <span className="text-xs text-muted-foreground">Sources</span>
      <span className={cn(chip, "border-border text-foreground")}>Web</span>
      <button
        type="button"
        disabled
        className={cn(chip, "border-dashed border-border text-muted-foreground")}
      >
        + Add your own source (soon)
      </button>
    </div>
  );
}

export function ChatTitle({ subPath }: { subPath: string }) {
  const threadId = sessionId(subPath);
  const navigate = useBbNavigate();
  const { byId } = useChatTree();
  // The way back up from a subsession: session first.
  const above: string[] = [];
  let parent = threadId === null ? null : byId.get(threadId)?.parentThreadId;
  while (parent && byId.has(parent) && !above.includes(parent)) {
    above.unshift(parent);
    parent = byId.get(parent)!.parentThreadId;
  }
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
      <ChatIcon className="size-4 shrink-0" />
      {above.map((id) => (
        <span key={id} className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() =>
              navigate.toPluginPanel("chats", { subPath: `t/${id}` })
            }
            className="max-w-[16rem] cursor-pointer truncate text-muted-foreground hover:text-foreground"
          >
            <ThreadTitle threadId={id} />
          </button>
          <span aria-hidden className="text-muted-foreground">
            /
          </span>
        </span>
      ))}
      <span className="truncate">
        {threadId === null ? "Chat" : <ThreadTitle threadId={threadId} />}
      </span>
    </span>
  );
}
