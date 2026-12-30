import { useCallback, useEffect, useMemo, useState } from "react";
import {
  experimental_showErrorToast as showErrorToast,
  useRealtime,
  useRpc,
  type PluginSidebarProject,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import type { ProjectRun } from "@/lib/project-tools";
import { cn } from "@/lib/utils";
import type { rpcContract } from "../server";
import { RunOutputDialog, RunSettingsDialog } from "./run-dialogs";
import { SubprojectsDialog } from "./subprojects-dialog";

type Runs = Readonly<Record<string, ProjectRun>>;

/** What a project row needs to offer running and subprojects. */
export interface ProjectTools {
  runnerEnabled: boolean;
  subprojectsEnabled: boolean;
  subprojectRunnerEnabled: boolean;
  runs: Runs;
  /** Projects being started or stopped right now. */
  busy: ReadonlySet<string>;
  onToggleRun: (project: PluginSidebarProject) => void;
  onEditRun: (project: PluginSidebarProject) => void;
  onShowOutput: (project: PluginSidebarProject) => void;
  onShowSubprojects: (project: PluginSidebarProject) => void;
}

type OpenDialog = {
  kind: "settings" | "output" | "subprojects";
  project: PluginSidebarProject;
};

export const isRunning = (projectRun: ProjectRun | undefined): boolean =>
  projectRun?.run?.status === "running" || projectRun?.run?.status === "background";

export function useProjectTools({
  runnerEnabled,
  subprojectsEnabled,
  subprojectRunnerEnabled,
}: {
  runnerEnabled: boolean;
  subprojectsEnabled: boolean;
  subprojectRunnerEnabled: boolean;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [runs, setRuns] = useState<Runs>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [dialog, setDialog] = useState<OpenDialog | null>(null);

  const load = useCallback(() => {
    rpc
      .call("runs_list")
      .then(({ projects }) => setRuns(projects))
      .catch(() => undefined);
  }, [rpc]);
  useEffect(load, [load]);
  useRealtime("runs-changed", load);

  const act = useCallback(
    async (projectId: string, method: "run_start" | "run_stop") => {
      setBusy((prev) => new Set(prev).add(projectId));
      try {
        const next = await rpc.call(method, { projectId });
        setRuns((prev) => ({ ...prev, [projectId]: next }));
      } catch (error) {
        showErrorToast({
          error,
          fallbackMessage:
            method === "run_start" ? "Could not start the project" : "Could not stop the project",
        });
      } finally {
        setBusy((prev) => {
          const next = new Set(prev);
          next.delete(projectId);
          return next;
        });
      }
    },
    [rpc],
  );

  const tools = useMemo<ProjectTools>(
    () => ({
      runnerEnabled,
      subprojectsEnabled,
      subprojectRunnerEnabled,
      runs,
      busy,
      onToggleRun: (project) => {
        const current = runs[project.id];
        if (isRunning(current)) void act(project.id, "run_stop");
        else if (current?.config) void act(project.id, "run_start");
        else setDialog({ kind: "settings", project });
      },
      onEditRun: (project) => setDialog({ kind: "settings", project }),
      onShowOutput: (project) => setDialog({ kind: "output", project }),
      onShowSubprojects: (project) => setDialog({ kind: "subprojects", project }),
    }),
    [runnerEnabled, subprojectsEnabled, subprojectRunnerEnabled, runs, busy, act],
  );

  return { tools, dialog, setDialog, setRuns, start: (id: string) => act(id, "run_start") };
}

/** ▶ on hover; a running project keeps a green dot and ■, a failed one a red dot and ▶. */
export function RunControl({
  project,
  tools,
  forceVisible,
}: {
  project: PluginSidebarProject;
  tools: ProjectTools;
  forceVisible: boolean;
}) {
  const projectRun = tools.runs[project.id];
  const running = isRunning(projectRun);
  const failed = projectRun?.run?.status === "failed";
  const busy = tools.busy.has(project.id);
  // A project that still runs keeps its ■ even with the feature switched off.
  if (project.isPersonal || (!tools.runnerEnabled && !running)) return null;

  const label = running ? `Stop ${project.name}` : `Start ${project.name}`;
  const state = running ? "Running" : (projectRun?.run?.problem ?? "");
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {running || failed ? (
        <button
          type="button"
          data-run-state={running ? "running" : "failed"}
          title={`${state}. Show output`}
          aria-label={`${project.name}: ${state}. Show output`}
          onClick={() => tools.onShowOutput(project)}
          className="inline-flex size-5 items-center justify-center rounded hover:bg-sidebar-border/70 [@media(hover:none)]:size-7"
        >
          <span className={cn("size-1.5 rounded-full", running ? "bg-green-500" : "bg-red-500")} />
        </button>
      ) : null}
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-pressed={running}
        disabled={busy}
        onClick={() => tools.onToggleRun(project)}
        className={cn(
          "size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-border/70 hover:text-sidebar-foreground disabled:animate-pulse [@media(hover:none)]:inline-flex [@media(hover:none)]:size-7",
          // Next to a dot it is always there: a button that appears on hover
          // would push the dot away from the pointer.
          running || failed || busy || forceVisible ? "inline-flex" : "hidden group-hover/proj:inline-flex",
        )}
      >
        <Icon
          name={running ? "Square" : "Play"}
          aria-hidden
          className={running ? "size-3 fill-current" : "size-3.5"}
        />
      </button>
    </div>
  );
}

export function ProjectToolsDialogs({
  state: { tools, dialog, setDialog, setRuns, start },
  onNavigate,
}: {
  state: ReturnType<typeof useProjectTools>;
  onNavigate: () => void;
}) {
  if (!dialog) return null;
  const { project } = dialog;
  const projectRun = tools.runs[project.id];
  const close = () => setDialog(null);

  if (dialog.kind === "subprojects") {
    return (
      <SubprojectsDialog
        key={project.id}
        project={project}
        runnerEnabled={tools.subprojectRunnerEnabled}
        onClose={close}
        onNavigate={onNavigate}
      />
    );
  }
  if (dialog.kind === "output") {
    return (
      <RunOutputDialog
        key={project.id}
        target={{ projectId: project.id, name: project.name }}
        projectRun={projectRun}
        busy={tools.busy.has(project.id)}
        onToggle={() => tools.onToggleRun(project)}
        onEdit={() => setDialog({ kind: "settings", project })}
        onClose={close}
      />
    );
  }
  return (
    <RunSettingsDialog
      key={project.id}
      target={{ projectId: project.id, name: project.name }}
      projectRun={projectRun}
      onSaved={(next, startNow) => {
        setRuns((prev) => ({ ...prev, [project.id]: next }));
        close();
        if (startNow) void start(project.id);
      }}
      onClose={close}
    />
  );
}
