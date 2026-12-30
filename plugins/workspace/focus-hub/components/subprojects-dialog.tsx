import { useCallback, useEffect, useState } from "react";
import {
  experimental_showErrorToast as showErrorToast,
  useBbNavigate,
  useRealtime,
  useRpc,
  type PluginSidebarProject,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import type { ProjectRun } from "@/lib/project-tools";
import { cn } from "@/lib/utils";
import type { Subproject, SubprojectState } from "../host-contract";
import type { rpcContract } from "../server";
import { RunOutputDialog, RunSettingsDialog } from "./run-dialogs";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const isActiveRun = (projectRun: ProjectRun | undefined) =>
  projectRun?.run?.status === "running" || projectRun?.run?.status === "background";

const AGENT_REASON: Partial<Record<SubprojectState, string>> = {
  modified: "You have uncommitted edits here, so it is not updated automatically.",
  "own-commits": "You have your own commits here, so it is not updated automatically.",
  diverged: "This checkout is on another line of history, so it is not updated automatically.",
};

function agentPrompt(item: Subproject): string {
  const source = item.webUrl ? ` (${item.webUrl})` : "";
  return [
    `Update the subproject \`${item.path}\`${source} to the latest \`${item.targetBranch}\`.`,
    `It is ${plural(item.behind, "commit")} behind and has local work: ${plural(item.modifiedFiles, "edited file")}, ${plural(item.untrackedFiles, "new file")}, ${plural(item.ownCommits, "own commit")}.`,
    "Keep all of my local work. First show what is new and what conflicts with it, and propose how to bring them together; change files only after I agree.",
  ].join("\n");
}

function StateBadge({ item }: { item: Subproject }) {
  const text =
    item.state === "unknown"
      ? "Not checked"
      : item.behind === 0
        ? "Up to date"
        : plural(item.behind, "new commit");
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-xs",
        item.behind > 0
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          : "bg-muted text-muted-foreground",
      )}
    >
      {text}
    </span>
  );
}

function SubprojectRow({
  item,
  updating,
  disabled,
  hidden,
  runnerEnabled,
  projectRun,
  busy,
  onUpdate,
  onAskAgent,
  onOpen,
  onToggleHidden,
  onToggleRun,
  onShowRunOutput,
  onEditRun,
}: {
  item: Subproject;
  updating: boolean;
  disabled: boolean;
  hidden: boolean;
  runnerEnabled: boolean;
  projectRun: ProjectRun | undefined;
  busy: boolean;
  onUpdate: (allowUntracked: boolean) => void;
  onAskAgent: () => void;
  onOpen: (url: string) => void;
  onToggleHidden: () => void;
  onToggleRun: () => void;
  onShowRunOutput: () => void;
  onEditRun: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const local = [
    item.modifiedFiles > 0 ? plural(item.modifiedFiles, "edited file") : null,
    item.untrackedFiles > 0 ? plural(item.untrackedFiles, "new file") : null,
    item.ownCommits > 0 ? plural(item.ownCommits, "own commit") : null,
  ].filter(Boolean);
  const reason = AGENT_REASON[item.state];
  const running = isActiveRun(projectRun);
  const failed = projectRun?.run?.status === "failed";
  const runnable = Boolean(projectRun?.config || item.startCommand);
  const runState = running ? "Running" : (projectRun?.run?.problem ?? "");

  return (
    <li className="space-y-1.5 rounded-lg border border-border p-3" data-subproject={item.path}>
      <div className="flex min-w-0 items-center gap-2">
        {item.webUrl ? (
          <button
            type="button"
            title={item.webUrl}
            onClick={() => onOpen(item.webUrl!)}
            className="min-w-0 truncate text-left text-sm font-medium text-foreground hover:underline"
          >
            {item.name}
          </button>
        ) : (
          <span className="min-w-0 truncate text-sm font-medium text-foreground">{item.name}</span>
        )}
        <StateBadge item={item} />
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {runnerEnabled ? (
            <>
              {running || failed ? (
                <button
                  type="button"
                  data-run-state={running ? "running" : "failed"}
                  title={`${runState}. Show output`}
                  aria-label={`${item.name}: ${runState}. Show output`}
                  onClick={onShowRunOutput}
                  className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      running ? "bg-green-500" : "bg-red-500",
                    )}
                  />
                </button>
              ) : null}
              {runnable ? (
                <button
                  type="button"
                  title={running ? `Stop ${item.name}` : `Start ${item.name}`}
                  aria-label={running ? `Stop ${item.name}` : `Start ${item.name}`}
                  aria-pressed={running}
                  disabled={busy}
                  onClick={onToggleRun}
                  className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:animate-pulse"
                >
                  <Icon
                    name={running ? "Square" : "Play"}
                    aria-hidden
                    className={running ? "size-3 fill-current" : "size-3.5"}
                  />
                </button>
              ) : null}
              <button
                type="button"
                title={`Run settings for ${item.name}`}
                aria-label={`Run settings for ${item.name}`}
                onClick={onEditRun}
                className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Icon name="Settings" aria-hidden className="size-3.5" />
              </button>
            </>
          ) : null}
          <button
            type="button"
            title={hidden ? "Show in the list" : "Hide from the list"}
            aria-label={hidden ? `Show ${item.name} in the list` : `Hide ${item.name} from the list`}
            onClick={onToggleHidden}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Icon name={hidden ? "Eye" : "EyeOff"} aria-hidden className="size-3.5" />
          </button>
        </div>
      </div>
      <p className="break-words text-xs text-muted-foreground">
        {item.path} · {item.branch ?? `pinned to ${item.head}`}
        {item.targetBranch && item.targetBranch !== item.branch ? ` → ${item.targetBranch}` : ""}
        {local.length > 0 ? ` · yours: ${local.join(", ")}` : ""}
      </p>
      {item.nested.length > 0 ? (
        <p className="break-words text-xs text-muted-foreground" title={item.nested.join("\n")}>
          {item.nested.length === 1 ? "1 nested repository updates" : `${item.nested.length} nested repositories update`}{" "}
          with it
        </p>
      ) : null}
      {item.error ? (
        <p className="break-words text-xs text-destructive">Could not check: {item.error}</p>
      ) : null}
      {item.behind > 0 ? (
        <>
          {reason ? <p className="text-xs text-muted-foreground">{reason}</p> : null}
          {confirming ? (
            <p className="text-xs text-foreground">
              {item.untrackedFiles === 1
                ? "Your new file stays as it is."
                : `Your ${item.untrackedFiles} new files stay as they are.`}{" "}
              Update?
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {reason ? (
              <Button type="button" size="sm" variant="outline" onClick={onAskAgent}>
                Ask an agent to update
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  if (item.state === "untracked" && !confirming) return setConfirming(true);
                  setConfirming(false);
                  onUpdate(item.state === "untracked");
                }}
              >
                {updating ? "Updating…" : confirming ? "Yes, update" : "Update"}
              </Button>
            )}
            {confirming ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            ) : item.compareUrl ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => onOpen(item.compareUrl!)}>
                What's new
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </li>
  );
}

function checkedText(items: readonly Subproject[]): string {
  const times = items.map((item) => item.checkedAt);
  const known = times.filter((time): time is number => time !== null);
  if (known.length < times.length || known.length === 0) return "Not all were checked yet";
  const oldest = new Date(Math.min(...known));
  return `Last checked ${oldest.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`;
}

export function SubprojectsDialog({
  project,
  runnerEnabled,
  onClose,
  onNavigate,
}: {
  project: PluginSidebarProject;
  runnerEnabled: boolean;
  onClose: () => void;
  onNavigate: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const [items, setItems] = useState<readonly Subproject[] | null>(null);
  const [hidden, setHidden] = useState<readonly string[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [checking, setChecking] = useState(false);
  const [updatingPath, setUpdatingPath] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [runs, setRuns] = useState<Readonly<Record<string, ProjectRun>>>({});
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [runDialog, setRunDialog] = useState<{
    kind: "settings" | "output";
    item: Subproject;
  } | null>(null);

  const load = useCallback(
    async (check: boolean) => {
      setProblem(null);
      setChecking(check);
      try {
        const list = await rpc.call("subprojects_list", { projectId: project.id, check });
        setItems(list.subprojects);
        setHidden(list.hidden);
        setTruncated(list.truncated);
      } catch (error) {
        setProblem(error instanceof Error ? error.message : String(error));
      } finally {
        setChecking(false);
      }
    },
    [rpc, project.id],
  );
  useEffect(() => void load(false), [load]);

  const loadRuns = useCallback(() => {
    rpc
      .call("subproject_runs_list", { projectId: project.id })
      .then(({ runs: next }) => setRuns(next))
      .catch(() => undefined);
  }, [rpc, project.id]);
  useEffect(loadRuns, [loadRuns]);
  useRealtime("runs-changed", loadRuns);

  const setItemRun = (path: string, next: ProjectRun) => {
    setRuns((prev) => ({ ...prev, [path]: next }));
  };

  const startItem = async (item: Subproject) => {
    setBusyPath(item.path);
    try {
      const next = await rpc.call("run_start", {
        projectId: project.id,
        subprojectPath: item.path,
      });
      setItemRun(item.path, next);
    } catch (error) {
      showErrorToast({ error, fallbackMessage: `Could not start ${item.name}` });
    } finally {
      setBusyPath(null);
    }
  };

  const stopItem = async (item: Subproject) => {
    setBusyPath(item.path);
    try {
      const next = await rpc.call("run_stop", {
        projectId: project.id,
        subprojectPath: item.path,
      });
      setItemRun(item.path, next);
    } catch (error) {
      showErrorToast({ error, fallbackMessage: `Could not stop ${item.name}` });
    } finally {
      setBusyPath(null);
    }
  };

  const toggleItem = (item: Subproject) => {
    if (isActiveRun(runs[item.path])) {
      void stopItem(item);
      return;
    }
    const current = runs[item.path];
    if (current?.config) {
      void startItem(item);
      return;
    }
    const command = item.startCommand;
    if (!command) {
      setRunDialog({ kind: "settings", item });
      return;
    }
    void (async () => {
      setBusyPath(item.path);
      try {
        const configured = await rpc.call("run_configure", {
          projectId: project.id,
          subprojectPath: item.path,
          config: { command, stopCommand: null, folder: null },
        });
        setItemRun(item.path, configured);
        const next = await rpc.call("run_start", {
          projectId: project.id,
          subprojectPath: item.path,
        });
        setItemRun(item.path, next);
      } catch (error) {
        showErrorToast({ error, fallbackMessage: `Could not start ${item.name}` });
      } finally {
        setBusyPath(null);
      }
    })();
  };

  const update = async (item: Subproject, allowUntracked: boolean) => {
    setUpdatingPath(item.path);
    try {
      const next = await rpc.call("subproject_update", {
        projectId: project.id,
        path: item.path,
        allowUntracked,
      });
      setItems((prev) => prev?.map((one) => (one.path === next.path ? next : one)) ?? null);
      if (next.state === "current") toast.success(`${next.name} is up to date`);
      else toast(`${next.name} was not updated`, { description: "It changed since the last check. See its new state." });
    } catch (error) {
      showErrorToast({ error, fallbackMessage: `Could not update ${item.name}` });
    } finally {
      setUpdatingPath(null);
    }
  };

  const toggleHidden = (path: string, hide: boolean) => {
    rpc
      .call("subproject_hide", { projectId: project.id, path, hidden: hide })
      .then((next) => setHidden(next.hidden))
      .catch((error) => showErrorToast({ error, fallbackMessage: "Could not change the list" }));
  };

  const hiddenSet = new Set(hidden);
  const visible = items?.filter((item) => !hiddenSet.has(item.path)) ?? [];
  const concealed = items?.filter((item) => hiddenSet.has(item.path)) ?? [];
  const rows = (list: readonly Subproject[], isHidden: boolean) => (
    <ul className="space-y-2">
      {list.map((item) => (
        <SubprojectRow
          key={item.path}
          item={item}
          hidden={isHidden}
          updating={updatingPath === item.path}
          disabled={checking || updatingPath !== null}
          runnerEnabled={runnerEnabled}
          projectRun={runs[item.path]}
          busy={busyPath === item.path}
          onUpdate={(allowUntracked) => void update(item, allowUntracked)}
          onAskAgent={() => {
            navigate.toCompose({
              projectId: project.id,
              initialPrompt: agentPrompt(item),
              focusPrompt: true,
            });
            onClose();
            onNavigate();
          }}
          onOpen={(url) => navigate.openUrl(url)}
          onToggleHidden={() => toggleHidden(item.path, !isHidden)}
          onToggleRun={() => toggleItem(item)}
          onShowRunOutput={() => setRunDialog({ kind: "output", item })}
          onEditRun={() => setRunDialog({ kind: "settings", item })}
        />
      ))}
    </ul>
  );

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{project.name}: subprojects</DialogTitle>
            <DialogDescription>
              Repositories inside this project that come from a server such as GitHub.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 text-xs text-muted-foreground">
              {items && items.length > 0 ? checkedText(visible.length > 0 ? visible : items) : ""}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={checking || items === null || items.length === 0 || updatingPath !== null}
              onClick={() => void load(true)}
            >
              <Icon name="RotateCcw" aria-hidden className={cn("size-3.5", checking && "animate-spin")} />
              {checking ? "Checking…" : "Check for updates"}
            </Button>
          </div>
          <div className="max-h-[55vh] min-w-0 space-y-2 overflow-y-auto">
            {problem ? <p className="break-words text-sm text-destructive">{problem}</p> : null}
            {items === null && !problem ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Looking for repositories…</p>
            ) : null}
            {items?.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No repositories from a server inside this project.
              </p>
            ) : null}
            {rows(visible, false)}
            {truncated ? (
              <p className="text-xs text-muted-foreground">
                The project is very large, so some folders were not looked into.
              </p>
            ) : null}
            {concealed.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setShowHidden((prev) => !prev)}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  Hidden · {concealed.length}
                  <Icon name={showHidden ? "ChevronDown" : "ChevronRight"} aria-hidden className="size-3" />
                </button>
                {showHidden ? rows(concealed, true) : null}
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      {runDialog ? (
        runDialog.kind === "output" ? (
          <RunOutputDialog
            target={{ projectId: project.id, name: runDialog.item.name, subprojectPath: runDialog.item.path }}
            projectRun={runs[runDialog.item.path]}
            busy={busyPath === runDialog.item.path}
            onToggle={() => toggleItem(runDialog.item)}
            onEdit={() => setRunDialog({ kind: "settings", item: runDialog.item })}
            onClose={() => setRunDialog(null)}
          />
        ) : (
          <RunSettingsDialog
            target={{ projectId: project.id, name: runDialog.item.name, subprojectPath: runDialog.item.path }}
            projectRun={runs[runDialog.item.path]}
            initialCommand={runDialog.item.startCommand}
            onSaved={(next, startNow) => {
              setItemRun(runDialog.item.path, next);
              setRunDialog(null);
              if (startNow) void startItem(runDialog.item);
            }}
            onClose={() => setRunDialog(null)}
          />
        )
      ) : null}
    </>
  );
}
