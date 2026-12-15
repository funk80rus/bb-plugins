import { useCallback, useEffect, useState } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import type { SessionTraceDto, rpcContract } from "../server";
import { sessionId } from "@/components/chat-page";
import { RefreshIcon } from "@/components/icons";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

const PHASE_COLORS: { key: keyof SessionTraceDto["turns"][number]["phases"]; label: string; color: string }[] = [
  { key: "thinking", label: "Thinking", color: "bg-violet-500" },
  { key: "model", label: "Model", color: "bg-blue-500" },
  { key: "tools", label: "Tools", color: "bg-emerald-500" },
  { key: "subagents", label: "Subagents", color: "bg-amber-500" },
  { key: "writing", label: "Writing", color: "bg-cyan-500" },
  { key: "waiting", label: "Waiting", color: "bg-slate-400" },
  { key: "startup", label: "Startup", color: "bg-zinc-400" },
  { key: "compaction", label: "Compaction", color: "bg-rose-400" },
];

export function ChatTraceTab({ subPath }: { subPath: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const threadId = sessionId(subPath);
  const [trace, setTrace] = useState<SessionTraceDto | null>(null);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (turnId?: string) => {
      if (!threadId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await rpc.call("sessionTrace", {
          threadId,
          ...(turnId ? { turnId } : {}),
        });
        setTrace(res);
        if (!turnId && res.turns.length > 0 && !res.focus) {
          const latest = res.turns[res.turns.length - 1]!;
          setSelectedTurnId(latest.id);
          const detailed = await rpc.call("sessionTrace", {
            threadId,
            turnId: latest.id,
          });
          setTrace(detailed);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [rpc, threadId],
  );

  useEffect(() => {
    setTrace(null);
    setSelectedTurnId(null);
    if (threadId) void load();
  }, [threadId, load]);

  if (!threadId) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Open a Chat session to inspect its trace.
      </div>
    );
  }

  const turns = trace?.turns ?? [];
  const activeTurn =
    turns.find((t) => t.id === (selectedTurnId ?? trace?.focus?.id)) ??
    turns[turns.length - 1] ??
    null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium">Session Trace</p>
          <p className="text-[11px] text-muted-foreground">
            {turns.length} {turns.length === 1 ? "turn" : "turns"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void load(selectedTurnId ?? undefined)}
            title="Refresh trace"
            aria-label="Refresh trace"
            className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <RefreshIcon className={cn("size-3.5", loading && "animate-spin")} />
          </button>
          <button
            type="button"
            onClick={() =>
              navigate.openUrl(
                `/plugins/agent-traces/traces/${encodeURIComponent(threadId)}`,
              )
            }
            title="Open full waterfall in Traces"
            className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            Full view
            <Icon name="ExternalLink" className="size-3" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
        {error ? (
          <p className="text-xs text-destructive">{error}</p>
        ) : loading && !trace ? (
          <p className="text-xs text-muted-foreground">Loading trace…</p>
        ) : turns.length === 0 ? (
          <p className="text-xs text-muted-foreground">No turns recorded yet.</p>
        ) : (
          <>
            {/* Turn selector */}
            <div className="space-y-1">
              {turns.map((turn) => {
                const selected = activeTurn?.id === turn.id;
                return (
                  <button
                    key={turn.id}
                    type="button"
                    onClick={() => {
                      setSelectedTurnId(turn.id);
                      void load(turn.id);
                    }}
                    className={cn(
                      "w-full cursor-pointer rounded-md border px-2.5 py-2 text-left transition-colors",
                      selected
                        ? "border-ring bg-accent/60"
                        : "border-border/70 hover:bg-accent/40",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium">
                        #{turn.index} {turn.prompt || "(no prompt)"}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {formatDuration(turn.durationMs)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{turn.toolCalls} tools</span>
                      {turn.subagents > 0 ? <span>· {turn.subagents} subagents</span> : null}
                      {turn.errors > 0 ? (
                        <span className="text-destructive">· {turn.errors} errors</span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active turn phase breakdown */}
            {activeTurn ? (
              <div className="rounded-lg border border-border p-2.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>Turn #{activeTurn.index} breakdown</span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatDuration(activeTurn.durationMs)}
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                  {PHASE_COLORS.map(({ key, color }) => {
                    const value = activeTurn.phases[key];
                    const total = Math.max(activeTurn.durationMs, 1);
                    if (value <= 0) return null;
                    return (
                      <div
                        key={key}
                        className={color}
                        style={{ width: `${Math.max(1, (value / total) * 100)}%` }}
                      />
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                  {PHASE_COLORS.filter(({ key }) => activeTurn.phases[key] > 0).map(
                    ({ key, label, color }) => (
                      <div key={key} className="flex items-center justify-between gap-1">
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                          <span className={cn("size-2 rounded-full", color)} />
                          {label}
                        </span>
                        <span className="tabular-nums">
                          {formatDuration(activeTurn.phases[key])}
                        </span>
                      </div>
                    ),
                  )}
                </div>
              </div>
            ) : null}

            {/* Spans list */}
            {trace?.focus && trace.focus.spans.length > 0 ? (
              <div className="space-y-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Spans ({trace.focus.spans.length})
                </p>
                <ul className="space-y-1">
                  {trace.focus.spans.map((span) => {
                    const dur =
                      span.end !== null ? Math.max(0, span.end - span.start) : null;
                    return (
                      <li
                        key={span.id}
                        className="rounded-md border border-border/60 px-2 py-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium">{span.name}</span>
                          <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                            {dur !== null ? formatDuration(dur) : span.status}
                          </span>
                        </div>
                        {span.detail ? (
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {span.detail}
                          </p>
                        ) : null}
                        {span.error ? (
                          <p className="mt-0.5 truncate text-[11px] text-destructive">
                            {span.error}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
