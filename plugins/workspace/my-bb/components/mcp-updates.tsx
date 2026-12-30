// MCP server and local model updates inside bb's own update card. Plugins
// cannot add rows to it, so sections are drawn into the card's element
// (data-testid "sidebar-update-card") after bb's rows. When bb itself has
// nothing to update its card does not exist, and a footer button with the same
// look shows the same card with these sections.
import { useEffect, useState } from "react";
import {
  useBbNavigate,
  useRpc,
  useSettings,
  type ExperimentalSidebarFooterDisclosureProps,
} from "@get-bb/plugin-sdk/app";
import type { LocalModel } from "../lib/local-models";
import type { McpServer } from "../lib/mcp-updates";
import type { rpcContract } from "../server";
import { LOCAL_MODELS_CHANGED } from "@/components/local-models";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/ui/icon";

export const FOOTER_LABEL = "MCP & model updates";
const BB_CARD = '[data-testid="sidebar-update-card"]';
const BB_BUTTON = '[data-testid="sidebar-update-button"]';
const MCP_SKIPPED = "my-bb:mcp-updates-skipped";
const MCP_CHANGED = "my-bb:mcp-updates-changed";
const MODELS_SKIPPED = "my-bb:local-models-updates-skipped";

const mcpKey = (server: McpServer) => `${server.name}@${server.latest}`;
const modelKey = (model: LocalModel) => `${model.id}@${model.latest}`;
const bare = (version: string | null) => version?.replace(/^v/, "") ?? "?";

function readSkipped(key: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
}

/** Outdated MCP servers the user has not skipped, while the switch is on. */
function usePendingMcp(): McpServer[] {
  const rpc = useRpc<typeof rpcContract>();
  const { values } = useSettings();
  const [outdated, setOutdated] = useState<McpServer[]>([]);
  const [skipped, setSkipped] = useState(() => readSkipped(MCP_SKIPPED));
  useEffect(() => {
    const load = () =>
      rpc.call("mcp_updates", { refresh: false }).then(
        ({ servers }) => setOutdated(servers.filter((s) => s.outdated)),
        () => setOutdated([]),
      );
    void load();
    const onChange = () => {
      setSkipped(readSkipped(MCP_SKIPPED));
      void load();
    };
    window.addEventListener(MCP_CHANGED, onChange);
    return () => window.removeEventListener(MCP_CHANGED, onChange);
  }, []);
  if (values?.mcpUpdatesCard !== true) return [];
  return outdated.filter((server) => !skipped.includes(mcpKey(server)));
}

/** Outdated local models the user has not skipped, while the switch is on. */
function usePendingModels(): LocalModel[] {
  const rpc = useRpc<typeof rpcContract>();
  const { values } = useSettings();
  const [outdated, setOutdated] = useState<LocalModel[]>([]);
  const [skipped, setSkipped] = useState(() => readSkipped(MODELS_SKIPPED));
  useEffect(() => {
    const load = () =>
      rpc.call("local_models", { refresh: false }).then(
        ({ models }) => setOutdated(models.filter((m) => m.outdated)),
        () => setOutdated([]),
      );
    void load();
    const onChange = () => {
      setSkipped(readSkipped(MODELS_SKIPPED));
      void load();
    };
    window.addEventListener(LOCAL_MODELS_CHANGED, onChange);
    return () => window.removeEventListener(LOCAL_MODELS_CHANGED, onChange);
  }, []);
  if (values?.localModelsUpdatesCard !== true) return [];
  return outdated.filter((model) => !skipped.includes(modelKey(model)));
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
 * Lives in the app overlay. Sections in bb's card are plain DOM, not a React
 * portal: a portal's events travel through this plugin's React tree, so bb's
 * card would see the pointer leave it and close.
 */
export function McpUpdatesInBbCard() {
  const pendingMcp = usePendingMcp();
  const pendingModels = usePendingModels();
  const { card, button } = useBbCard();
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const mcpNames = pendingMcp.map(mcpKey).join(" ");
  const modelNames = pendingModels.map(modelKey).join(" ");
  useEffect(() => {
    if (card === null || (pendingMcp.length === 0 && pendingModels.length === 0)) {
      return;
    }
    const host = element("div", "");
    host.dataset.myBbMcpUpdates = "";
    if (pendingMcp.length > 0) {
      host.append(
        drawGroup({
          title: "MCP servers",
          ariaLabel: "MCP updates",
          iconSvg: CLOUD,
          items: pendingMcp.map((s) => ({
            label: s.name,
            version: `${bare(s.installed)} → ${bare(s.latest)}`,
          })),
          updateLabel: mcpUpdateLabel(pendingMcp.length),
          skip: () => skipAllMcp(pendingMcp),
          update: () => startMcpUpdate(rpc, pendingMcp),
          open: (threadId) => navigate.toThread(threadId),
        }),
      );
    }
    if (pendingModels.length > 0) {
      host.append(
        drawGroup({
          title: "Local models",
          ariaLabel: "Local model updates",
          iconSvg: LAPTOP,
          items: pendingModels.map((m) => ({
            label: m.name,
            version: `${bare(m.installed)} → ${bare(m.latest)}`,
          })),
          updateLabel: modelUpdateLabel(pendingModels.length),
          skip: () => skipAllModels(pendingModels),
          update: () => startModelUpdate(rpc, pendingModels),
          open: (threadId) => navigate.toThread(threadId),
        }),
      );
    }
    // Appended after bb's own children, which React keeps in front of it.
    card.append(host);
    return () => host.remove();
  }, [card, mcpNames, modelNames]);
  // Our footer button only stands in for bb's while bb's is missing.
  const hideOwn =
    button || (pendingMcp.length === 0 && pendingModels.length === 0);
  return (
    <>
      {/* bb's rows get a heading too, so the groups read apart. */}
      <style>{`${BB_CARD}:has([data-my-bb-mcp-updates]) ul[aria-label="Updates"]::before { content: "CLIs and plugins"; display: block; margin-bottom: 0.25rem; font-size: 11px; color: var(--muted-foreground); }`}</style>
      {hideOwn && (
        <style>{`button[aria-label="${FOOTER_LABEL}"] { display: none !important; }`}</style>
      )}
    </>
  );
}

function skipAllMcp(pending: McpServer[]) {
  localStorage.setItem(
    MCP_SKIPPED,
    JSON.stringify([...readSkipped(MCP_SKIPPED), ...pending.map(mcpKey)]),
  );
  window.dispatchEvent(new Event(MCP_CHANGED));
}

function skipAllModels(pending: LocalModel[]) {
  localStorage.setItem(
    MODELS_SKIPPED,
    JSON.stringify([...readSkipped(MODELS_SKIPPED), ...pending.map(modelKey)]),
  );
  window.dispatchEvent(new Event(LOCAL_MODELS_CHANGED));
}

async function startMcpUpdate(
  rpc: ReturnType<typeof useRpc<typeof rpcContract>>,
  pending: McpServer[],
): Promise<string> {
  const { threadId } = await rpc.call("update_mcp", {
    servers: pending.map((server) => server.name),
  });
  return threadId;
}

async function startModelUpdate(
  rpc: ReturnType<typeof useRpc<typeof rpcContract>>,
  pending: LocalModel[],
): Promise<string> {
  const { threadId } = await rpc.call("update_local_models", {
    models: pending.map((model) => model.id),
  });
  return threadId;
}

const mcpUpdateLabel = (count: number) =>
  `Update ${count} MCP ${count === 1 ? "server" : "servers"} with an agent`;

const modelUpdateLabel = (count: number) =>
  `Update ${count} local ${count === 1 ? "model" : "models"} with an agent`;

const CLOUD =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="size-3.5 shrink-0"><path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.78A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 7 19z"/></svg>';

const LAPTOP =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="size-3.5 shrink-0"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>';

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

function drawGroup({
  title,
  ariaLabel,
  iconSvg,
  items,
  updateLabel,
  skip,
  update,
  open,
}: {
  title: string;
  ariaLabel: string;
  iconSvg: string;
  items: { label: string; version: string }[];
  updateLabel: string;
  skip: () => void;
  update: () => Promise<string>;
  open: (threadId: string) => void;
}): HTMLElement {
  const host = element("div", "");
  host.append(element("div", "-mx-3 my-3 border-t border-border"));
  const head = element("div", "mb-2 flex items-center gap-3");
  head.append(
    element("span", "min-w-0 flex-1 truncate font-medium text-foreground", title),
  );
  const skipBtn = element(
    "button",
    "cursor-pointer text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
    "Skip",
  );
  skipBtn.type = "button";
  skipBtn.title = "Hide until a newer version is out";
  skipBtn.addEventListener("click", skip);
  head.append(skipBtn);
  host.append(head);
  const list = element("ul", "space-y-0.5");
  list.setAttribute("aria-label", ariaLabel);
  for (const item of items) {
    const row = element("li", "flex h-6 items-center gap-2");
    row.insertAdjacentHTML("beforeend", iconSvg);
    row.append(
      element("span", "min-w-0 truncate", item.label),
      element(
        "span",
        "ml-auto shrink-0 tabular-nums text-muted-foreground",
        item.version,
      ),
    );
    list.append(row);
  }
  host.append(list);
  const error = element("p", "mt-2 hidden text-destructive");
  const updateBtn = element(
    "button",
    cn(buttonVariants({ variant: "secondary", size: "sm" }), "mt-3 h-7 w-full"),
    updateLabel,
  );
  updateBtn.type = "button";
  updateBtn.addEventListener("click", () => {
    updateBtn.disabled = true;
    updateBtn.textContent = "Starting…";
    error.classList.add("hidden");
    update().then(open, (cause: unknown) => {
      error.textContent =
        cause instanceof Error ? cause.message : "Could not start";
      error.classList.remove("hidden");
      updateBtn.disabled = false;
      updateBtn.textContent = updateLabel;
    });
  });
  host.append(error, updateBtn);
  return host;
}

/** The same card, for when bb has nothing to update. */
export function McpUpdatesCard({
  dismiss,
}: ExperimentalSidebarFooterDisclosureProps) {
  const pendingMcp = usePendingMcp();
  const pendingModels = usePendingModels();
  if (pendingMcp.length === 0 && pendingModels.length === 0) return null;
  return (
    <div className="m-2 rounded-lg border border-border bg-popover p-3 text-xs text-popover-foreground shadow-md">
      {pendingMcp.length > 0 ? (
        <UpdateSection
          title="MCP servers"
          ariaLabel="MCP updates"
          icon="Cloud"
          divided={false}
          items={pendingMcp.map((s) => ({
            key: s.name,
            label: s.name,
            version: `${bare(s.installed)} → ${bare(s.latest)}`,
          }))}
          updateLabel={mcpUpdateLabel(pendingMcp.length)}
          onSkip={() => {
            skipAllMcp(pendingMcp);
            if (pendingModels.length === 0) dismiss();
          }}
          onUpdate={(rpc) => startMcpUpdate(rpc, pendingMcp)}
          onDone={dismiss}
        />
      ) : null}
      {pendingModels.length > 0 ? (
        <UpdateSection
          title="Local models"
          ariaLabel="Local model updates"
          icon="Laptop"
          divided={pendingMcp.length > 0}
          items={pendingModels.map((m) => ({
            key: m.id,
            label: m.name,
            version: `${bare(m.installed)} → ${bare(m.latest)}`,
          }))}
          updateLabel={modelUpdateLabel(pendingModels.length)}
          onSkip={() => {
            skipAllModels(pendingModels);
            if (pendingMcp.length === 0) dismiss();
          }}
          onUpdate={(rpc) => startModelUpdate(rpc, pendingModels)}
          onDone={dismiss}
        />
      ) : null}
    </div>
  );
}

function UpdateSection({
  title,
  ariaLabel,
  icon,
  divided,
  items,
  updateLabel,
  onSkip,
  onUpdate,
  onDone,
}: {
  title: string;
  ariaLabel: string;
  icon: string;
  divided: boolean;
  items: { key: string; label: string; version: string }[];
  updateLabel: string;
  onSkip: () => void;
  onUpdate: (
    rpc: ReturnType<typeof useRpc<typeof rpcContract>>,
  ) => Promise<string>;
  onDone?: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = async () => {
    setStarting(true);
    setError(null);
    try {
      const threadId = await onUpdate(rpc);
      onDone?.();
      navigate.toThread(threadId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start");
    } finally {
      setStarting(false);
    }
  };
  return (
    <div>
      {divided && <div className="-mx-3 my-3 border-t border-border" />}
      <div className="mb-2 flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          {title}
        </span>
        <button
          type="button"
          onClick={onSkip}
          title="Hide until a newer version is out"
          className="cursor-pointer text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Skip
        </button>
      </div>
      <ul className="space-y-0.5" aria-label={ariaLabel}>
        {items.map((item) => (
          <li key={item.key} className="flex h-6 items-center gap-2">
            <Icon name={icon} className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{item.label}</span>
            <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">
              {item.version}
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
        {starting ? "Starting…" : updateLabel}
      </Button>
    </div>
  );
}
