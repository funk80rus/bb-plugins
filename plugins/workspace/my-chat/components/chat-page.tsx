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
import type { Mode, Source, rpcContract } from "../server";
import { Greeting } from "@/components/greeting";
import {
  CalendarIcon,
  ChatIcon,
  GlobeIcon,
  GoogleIcon,
  ResearchIcon,
  TelegramIcon,
} from "@/components/icons";
import { useChatTree } from "@/lib/chat-tree";
import { rememberMode } from "@/lib/session-modes";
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
const MODE_PICKED = "my-chat:mode-picked";
const LAST_HOME = "my-chat:home";
const LAST_SOURCES = "my-chat:sources";
/** The sub-path of the new-session page. */
export const NEW_SESSION = "new";

/**
 * Where Chat was last left: a session (`t/<id>`) or the new-session page.
 * Kept in memory only, like Home keeps its place: coming back to the Chat tab
 * shows what was there, and an app reload starts on a new session.
 */
let lastView: string | null = null;
/** An earlier version kept the last session in storage; drop it. */
localStorage.removeItem("my-chat:last");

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

/** Makes the new-session page start in this mode, also when it is open. */
export function pickMode(mode: Mode) {
  localStorage.setItem(LAST_MODE, mode);
  window.dispatchEvent(new CustomEvent(MODE_PICKED, { detail: mode }));
}

/** `t/<threadId>` is a session; anything else starts a new one. */
export function sessionId(subPath: string): string | null {
  return subPath.startsWith("t/") ? decodeURIComponent(subPath.slice(2)) : null;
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
    if (threadId !== null || subPath === NEW_SESSION) lastView = subPath;
  }, [threadId, subPath]);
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
 * Entering Chat (its root) shows what was there when the user left, while the
 * app has not been reloaded: the same session if it still exists, or the
 * new-session page. With nothing remembered, the new-session page.
 */
function ResumeOrNew() {
  const navigate = useBbNavigate();
  const { byId, loading } = useChatTree();
  const last = lastView !== null ? sessionId(lastView) : null;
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
  const sources = useSources();
  const [mode, setMode] = useState<Mode>(() =>
    localStorage.getItem(LAST_MODE) === "research" ? "research" : "chat",
  );
  useEffect(() => {
    const onPick = (event: Event) => setMode((event as CustomEvent<Mode>).detail);
    window.addEventListener(MODE_PICKED, onPick);
    return () => window.removeEventListener(MODE_PICKED, onPick);
  }, []);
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
                ...(mode === "research"
                  ? { sources: sources.active, web: sources.web }
                  : {}),
                request: request as unknown as Record<string, unknown>,
              });
              rememberMode(threadId, mode);
              navigate.toPluginPanel("chats", { subPath: `t/${threadId}` });
            }}
          />
        )}
        <Sources shown={mode === "research"} {...sources} />
      </div>
    </div>
  );
}

const SOURCE_LABEL: Record<Source, string> = {
  telegram: "Telegram",
  calendar: "Google Calendar",
  workspace: "Google Workspace",
};
const SOURCE_ICON: Record<Source, typeof GlobeIcon> = {
  telegram: TelegramIcon,
  calendar: CalendarIcon,
  workspace: GoogleIcon,
};

/** Sources added for research sessions, kept between sessions. */
function useSources() {
  const rpc = useRpc<typeof rpcContract>();
  const [available, setAvailable] = useState<Source[]>([]);
  const [added, setAdded] = useState<Source[]>(() => {
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem(LAST_SOURCES) ?? "[]",
      );
      return Array.isArray(saved)
        ? saved.filter((item): item is Source => item in SOURCE_LABEL)
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    rpc.call("sources", {}).then(
      ({ available }) => setAvailable(available),
      () => setAvailable([]),
    );
  }, []);
  const toggle = (source: Source) =>
    setAdded((current) => {
      const next = current.includes(source)
        ? current.filter((item) => item !== source)
        : [...current, source];
      localStorage.setItem(LAST_SOURCES, JSON.stringify(next));
      return next;
    });
  // The web starts on for every new session; switching it off is not kept.
  const [web, setWeb] = useState(true);
  const toggleWeb = () => setWeb((current) => !current);
  // A source whose connection is gone is not sent.
  const active = added.filter((source) => available.includes(source));
  return { available, active, toggle, web, toggleWeb };
}

/**
 * Research sources: the web (on unless switched off) and the ones the user
 * added. It keeps its place in Chat mode too, so switching modes moves nothing
 * above it.
 */
function Sources({
  shown,
  available,
  active,
  toggle,
  web,
  toggleWeb,
}: { shown: boolean } & ReturnType<typeof useSources>) {
  return (
    <div
      className={cn(
        "mt-4 transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none",
        shown
          ? "opacity-100"
          : "invisible -translate-y-1 opacity-0 max-md:hidden",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Sources</span>
        <SourceChip
          label="Web"
          icon={GlobeIcon}
          added={web}
          onToggle={toggleWeb}
          addedHint="On: the agent searches the internet. Click to answer from the model's own knowledge only."
          removedHint="Off: no internet, the agent answers from its own knowledge. Click to turn the web on."
        />
        {available.map((source) => (
          <SourceChip
            key={source}
            label={SOURCE_LABEL[source]}
            icon={SOURCE_ICON[source]}
            added={active.includes(source)}
            onToggle={() => toggle(source)}
            addedHint={`Added: the agent searches your ${SOURCE_LABEL[source]}. Click to remove.`}
            removedHint={`Not added. Click to let the agent search your ${SOURCE_LABEL[source]}.`}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * The source's icon leads, so each chip is told apart at a glance. Added:
 * filled, with ×. Not added: dashed outline, with a plus.
 */
function SourceChip({
  label,
  icon: Icon,
  added,
  onToggle,
  addedHint,
  removedHint,
}: {
  label: string;
  icon: typeof GlobeIcon;
  added: boolean;
  onToggle: () => void;
  addedHint: string;
  removedHint: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={added}
      title={added ? addedHint : removedHint}
      onClick={onToggle}
      className={cn(
        "group/chip inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-7",
        added
          ? "border-primary bg-primary text-primary-foreground"
          : "border-dashed border-muted-foreground/40 bg-transparent text-muted-foreground hover:border-foreground/60 hover:text-foreground",
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      {label}
      {added ? (
        <span
          aria-hidden
          className="-mr-1 ml-0.5 opacity-70 group-hover/chip:opacity-100"
        >
          ×
        </span>
      ) : (
        <span aria-hidden className="-mr-1 ml-0.5">
          <PlusMark />
        </span>
      )}
    </button>
  );
}

function PlusMark() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M8 3.5v9M3.5 8h9" />
    </svg>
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
