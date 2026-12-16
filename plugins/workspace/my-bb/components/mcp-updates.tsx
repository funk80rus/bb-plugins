// The card for MCP server updates: like bb's own update card, which plugins
// cannot add rows to. Its footer button shows only while there are updates.
import { useEffect, useState } from "react";
import {
  useBbNavigate,
  useRpc,
  useSettings,
  type ExperimentalSidebarFooterDisclosureProps,
} from "@get-bb/plugin-sdk/app";
import type { McpServer } from "../lib/mcp-updates";
import type { rpcContract } from "../server";
import { Button } from "@/components/ui/button";

export const FOOTER_LABEL = "MCP updates";
const SKIPPED = "my-bb:mcp-updates-skipped";
const CHANGED = "my-bb:mcp-updates-changed";

const versionKey = (server: McpServer) => `${server.name}@${server.latest}`;

function readSkipped(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SKIPPED) ?? "[]");
  } catch {
    return [];
  }
}

/** Outdated servers the user has not skipped. */
function usePending(): McpServer[] {
  const rpc = useRpc<typeof rpcContract>();
  const [outdated, setOutdated] = useState<McpServer[]>([]);
  const [skipped, setSkipped] = useState(readSkipped);
  useEffect(() => {
    rpc.call("mcp_updates", { refresh: false }).then(
      ({ servers }) => setOutdated(servers.filter((s) => s.outdated)),
      () => setOutdated([]),
    );
    const onChange = () => setSkipped(readSkipped());
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, []);
  return outdated.filter((server) => !skipped.includes(versionKey(server)));
}

/**
 * Lives in the app overlay: hides the footer button while there is nothing to
 * show, and opens the card once when there is.
 */
export function McpUpdatesWatcher({ open }: { open: () => void }) {
  const { values } = useSettings();
  const pending = usePending();
  const show = values?.mcpUpdatesCard === true && pending.length > 0;
  useEffect(() => {
    if (show) open();
  }, [show]);
  return show ? null : (
    <style>{`button[aria-label="${FOOTER_LABEL}"] { display: none !important; }`}</style>
  );
}

function updatePrompt(servers: McpServer[]): string {
  const list = servers
    .map((s) => `- ${s.name}: ${s.installed} → ${s.latest} (${s.path}; ${s.source})`)
    .join("\n");
  return `Обнови локальные MCP-серверы. Как они устроены — ~/.agents/mcp/README.md.

${list}

Перед обновлением посмотри, что изменилось в новых версиях, и предупреди о несовместимостях. Сохрани старую версию, чтобы можно было откатиться. Настройки в servers.json (в том числе ограничения в env) не меняй. Если у сервера есть аддон внутри приложения (Blender, Godot), проверь, что версии совпадают. После обновления перезапусти мост и проверь каждый сервер: bb mcp-gateway test <имя>.`;
}

export function McpUpdatesCard({
  dismiss,
}: ExperimentalSidebarFooterDisclosureProps) {
  const navigate = useBbNavigate();
  const pending = usePending();
  if (pending.length === 0) return null;
  const skip = () => {
    localStorage.setItem(
      SKIPPED,
      JSON.stringify([...readSkipped(), ...pending.map(versionKey)]),
    );
    window.dispatchEvent(new Event(CHANGED));
    dismiss();
  };
  return (
    <div className="m-2 space-y-2 rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">
          {pending.length} MCP {pending.length === 1 ? "update" : "updates"}
        </span>
        <button
          type="button"
          onClick={skip}
          title="Hide until a newer version is out"
          className="cursor-pointer text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Skip
        </button>
      </div>
      <ul className="space-y-1">
        {pending.map((server) => (
          <li key={server.name} className="flex justify-between gap-3">
            <span className="truncate">{server.name}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {server.installed?.replace(/^v/, "")} →{" "}
              {server.latest?.replace(/^v/, "")}
            </span>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        className="w-full"
        onClick={() => {
          dismiss();
          navigate.toCompose({
            initialPrompt: updatePrompt(pending),
            focusPrompt: true,
          });
        }}
      >
        Update with an agent
      </Button>
    </div>
  );
}
