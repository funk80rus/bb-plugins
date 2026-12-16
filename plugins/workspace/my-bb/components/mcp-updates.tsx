// MCP server updates inside bb's own update card. Plugins cannot add rows to
// it, so the section is drawn into the card's element (data-testid
// "sidebar-update-card") after bb's rows. When bb itself has nothing to
// update its card does not exist, and a footer button with the same look
// shows the same card with only this section.
import { useEffect, useState } from "react";
import {
  useBbNavigate,
  useRpc,
  useSettings,
  type ExperimentalSidebarFooterDisclosureProps,
} from "@get-bb/plugin-sdk/app";
import type { McpServer } from "../lib/mcp-updates";
import type { rpcContract } from "../server";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/ui/icon";

export const FOOTER_LABEL = "MCP updates";
const BB_CARD = '[data-testid="sidebar-update-card"]';
const BB_BUTTON = '[data-testid="sidebar-update-button"]';
const SKIPPED = "my-bb:mcp-updates-skipped";
const CHANGED = "my-bb:mcp-updates-changed";

const versionKey = (server: McpServer) => `${server.name}@${server.latest}`;
const bare = (version: string | null) => version?.replace(/^v/, "") ?? "?";

function readSkipped(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SKIPPED) ?? "[]");
  } catch {
    return [];
  }
}

/** Outdated servers the user has not skipped, while the switch is on. */
function usePending(): McpServer[] {
  const rpc = useRpc<typeof rpcContract>();
  const { values } = useSettings();
  const [outdated, setOutdated] = useState<McpServer[]>([]);
  const [skipped, setSkipped] = useState(readSkipped);
  useEffect(() => {
    const load = () =>
      rpc.call("mcp_updates", { refresh: false }).then(
        ({ servers }) => setOutdated(servers.filter((s) => s.outdated)),
        () => setOutdated([]),
      );
    void load();
    const onChange = () => {
      setSkipped(readSkipped());
      void load();
    };
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, []);
  if (values?.mcpUpdatesCard !== true) return [];
  return outdated.filter((server) => !skipped.includes(versionKey(server)));
}

/** bb's card element while it is open, and whether bb's button exists. */
function useBbCard() {
  const [card, setCard] = useState<HTMLElement | null>(null);
  const [button, setButton] = useState(false);
  useEffect(() => {
    const look = () => {
      setCard(document.querySelector<HTMLElement>(BB_CARD));
      setButton(document.querySelector(BB_BUTTON) !== null);
    };
    look();
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return { card, button };
}

/**
 * Lives in the app overlay. The section in bb's card is plain DOM, not a React
 * portal: a portal's events travel through this plugin's React tree, so bb's
 * card would see the pointer leave it and close.
 */
export function McpUpdatesInBbCard() {
  const pending = usePending();
  const { card, button } = useBbCard();
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const names = pending.map(versionKey).join(" ");
  useEffect(() => {
    if (card === null || pending.length === 0) return;
    const host = drawSection(pending, {
      skip: () => skipAll(pending),
      update: () => startUpdate(rpc, pending),
      open: (threadId) => navigate.toThread(threadId),
    });
    // Appended after bb's own children, which React keeps in front of it.
    card.append(host);
    return () => host.remove();
  }, [card, names]);
  // Our footer button only stands in for bb's while bb's is missing.
  const hideOwn = button || pending.length === 0;
  return (
    <>
      {/* bb's rows get a heading too, so the two groups read apart. */}
      <style>{`${BB_CARD}:has([data-my-bb-mcp-updates]) ul[aria-label="Updates"]::before { content: "CLIs and plugins"; display: block; margin-bottom: 0.25rem; font-size: 11px; color: var(--muted-foreground); }`}</style>
      {hideOwn && (
        <style>{`button[aria-label="${FOOTER_LABEL}"] { display: none !important; }`}</style>
      )}
    </>
  );
}

function skipAll(pending: McpServer[]) {
  localStorage.setItem(
    SKIPPED,
    JSON.stringify([...readSkipped(), ...pending.map(versionKey)]),
  );
  window.dispatchEvent(new Event(CHANGED));
}

async function startUpdate(
  rpc: ReturnType<typeof useRpc<typeof rpcContract>>,
  pending: McpServer[],
): Promise<string> {
  const { threadId } = await rpc.call("update_mcp", {
    servers: pending.map((server) => server.name),
  });
  return threadId;
}

const updateLabel = (count: number) =>
  `Update ${count} MCP ${count === 1 ? "server" : "servers"} with an agent`;

const CLOUD =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="size-3.5 shrink-0"><path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.78A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 7 19z"/></svg>';

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function drawSection(
  pending: McpServer[],
  actions: {
    skip: () => void;
    update: () => Promise<string>;
    open: (threadId: string) => void;
  },
): HTMLElement {
  const host = element("div", "");
  host.dataset.myBbMcpUpdates = "";
  host.append(element("div", "-mx-3 my-3 border-t border-border"));
  const head = element("div", "mb-2 flex items-center gap-3");
  head.append(
    element("span", "min-w-0 flex-1 truncate font-medium text-foreground", "MCP servers"),
  );
  const skip = element(
    "button",
    "cursor-pointer text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
    "Skip",
  );
  skip.type = "button";
  skip.title = "Hide until a newer version is out";
  skip.addEventListener("click", actions.skip);
  head.append(skip);
  host.append(head);
  const list = element("ul", "space-y-0.5");
  list.setAttribute("aria-label", "MCP updates");
  for (const server of pending) {
    const row = element("li", "flex h-6 items-center gap-2");
    row.insertAdjacentHTML("beforeend", CLOUD);
    row.append(
      element("span", "min-w-0 truncate", server.name),
      element(
        "span",
        "ml-auto shrink-0 tabular-nums text-muted-foreground",
        `${bare(server.installed)} → ${bare(server.latest)}`,
      ),
    );
    list.append(row);
  }
  host.append(list);
  const error = element("p", "mt-2 hidden text-destructive");
  const update = element(
    "button",
    cn(buttonVariants({ variant: "secondary", size: "sm" }), "mt-3 h-7 w-full"),
    updateLabel(pending.length),
  );
  update.type = "button";
  update.addEventListener("click", () => {
    update.disabled = true;
    update.textContent = "Starting…";
    error.classList.add("hidden");
    actions.update().then(actions.open, (cause: unknown) => {
      error.textContent =
        cause instanceof Error ? cause.message : "Could not start";
      error.classList.remove("hidden");
      update.disabled = false;
      update.textContent = updateLabel(pending.length);
    });
  });
  host.append(error, update);
  return host;
}

/** The same card, for when bb has nothing to update. */
export function McpUpdatesCard({
  dismiss,
}: ExperimentalSidebarFooterDisclosureProps) {
  const pending = usePending();
  if (pending.length === 0) return null;
  return (
    <div className="m-2 rounded-lg border border-border bg-popover p-3 text-xs text-popover-foreground shadow-md">
      <McpSection pending={pending} divided={false} onDone={dismiss} />
    </div>
  );
}

function McpSection({
  pending,
  divided,
  onDone,
}: {
  pending: McpServer[];
  divided: boolean;
  onDone?: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skip = () => {
    localStorage.setItem(
      SKIPPED,
      JSON.stringify([...readSkipped(), ...pending.map(versionKey)]),
    );
    window.dispatchEvent(new Event(CHANGED));
    onDone?.();
  };
  const update = async () => {
    setStarting(true);
    setError(null);
    try {
      const { threadId } = await rpc.call("update_mcp", {
        servers: pending.map((server) => server.name),
      });
      onDone?.();
      navigate.toThread(threadId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start");
    } finally {
      setStarting(false);
    }
  };
  const count = pending.length;
  return (
    <div>
      {divided && <div className="-mx-3 my-3 border-t border-border" />}
      <div className="mb-2 flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          MCP servers
        </span>
        <button
          type="button"
          onClick={skip}
          title="Hide until a newer version is out"
          className="cursor-pointer text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Skip
        </button>
      </div>
      <ul className="space-y-0.5" aria-label="MCP updates">
        {pending.map((server) => (
          <li key={server.name} className="flex h-6 items-center gap-2">
            <Icon name="Cloud" className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{server.name}</span>
            <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">
              {bare(server.installed)} → {bare(server.latest)}
            </span>
          </li>
        ))}
      </ul>
      {error !== null && <p className="mt-2 text-destructive">{error}</p>}
      <Button
        size="sm"
        variant="secondary"
        className="mt-3 h-7 w-full"
        disabled={starting}
        onClick={() => void update()}
      >
        {starting
          ? "Starting…"
          : `Update ${count} MCP ${count === 1 ? "server" : "servers"} with an agent`}
      </Button>
    </div>
  );
}
