import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  experimental_showErrorToast as showErrorToast,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ProjectRun } from "@/lib/project-tools";
import { runConfigSchema } from "@/lib/runner-model";
import type { rpcContract } from "../server";

const OUTPUT_REFRESH_MS = 2_000;

export interface RunDialogTarget {
  projectId: string;
  name: string;
  subprojectPath?: string | null;
}

const inputOf = (target: RunDialogTarget) =>
  target.subprojectPath
    ? { projectId: target.projectId, subprojectPath: target.subprojectPath }
    : { projectId: target.projectId };

const isActive = (projectRun: ProjectRun | undefined) =>
  projectRun?.run?.status === "running" || projectRun?.run?.status === "background";

function Field({
  label,
  hint,
  ...input
}: { label: string; hint: string } & React.ComponentProps<typeof Input>) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-foreground">{label}</span>
      <Input
        {...input}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className="font-mono text-xs placeholder:text-muted-foreground/60"
      />
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </label>
  );
}

export function RunSettingsDialog({
  target,
  projectRun,
  initialCommand,
  onSaved,
  onClose,
}: {
  target: RunDialogTarget;
  projectRun: ProjectRun | undefined;
  initialCommand?: string | null;
  onSaved: (next: ProjectRun, startNow: boolean) => void;
  onClose: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const saved = projectRun?.config ?? null;
  const active = isActive(projectRun);
  const [command, setCommand] = useState(saved?.command ?? initialCommand ?? "");
  const [stopCommand, setStopCommand] = useState(saved?.stopCommand ?? "");
  const [folder, setFolder] = useState(saved?.folder ?? "");
  const [submitting, setSubmitting] = useState(false);

  const parsed = runConfigSchema.safeParse({
    command,
    stopCommand: stopCommand.trim() || null,
    folder: folder.trim() || null,
  });
  const folderProblem =
    !parsed.success && parsed.error.issues.some((issue) => issue.path[0] === "folder");

  const save = async (config: typeof saved, startNow: boolean) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      onSaved(await rpc.call("run_configure", { ...inputOf(target), config }), startNow);
    } catch (error) {
      showErrorToast({ error, fallbackMessage: "Could not save the run settings" });
      setSubmitting(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (parsed.success) void save(parsed.data, !active);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Run {target.name}</DialogTitle>
          <DialogDescription>
            ▶ runs this command in the background, ■ ends it and everything it started.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Field
            label="Start command"
            hint={
              target.subprojectPath
                ? "Runs in the subproject folder."
                : "Runs in the project folder."
            }
            autoFocus
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            placeholder="e.g. npm run dev"
          />
          <Field
            label="Stop command (optional)"
            hint="Needed when the start command returns at once, such as docker compose up -d."
            value={stopCommand}
            onChange={(event) => setStopCommand(event.target.value)}
            placeholder="e.g. docker compose down"
          />
          <Field
            label="Folder (optional)"
            hint={
              folderProblem
                ? target.subprojectPath
                  ? "Use a folder inside the subproject, such as web."
                  : "Use a folder inside the project, such as web."
                : target.subprojectPath
                  ? "When the command runs in a folder inside the subproject."
                  : "When the command runs in a folder inside the project."
            }
            aria-invalid={folderProblem}
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            placeholder="e.g. web"
          />
          <DialogFooter className="pt-2">
            {saved && !active ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive sm:mr-auto"
                disabled={submitting}
                onClick={() => void save(null, false)}
              >
                Remove
              </Button>
            ) : null}
            {active ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submitting || !parsed.success}
                onClick={() => parsed.success && void save(parsed.data, false)}
              >
                Save
              </Button>
            )}
            <Button type="submit" size="sm" disabled={submitting || !parsed.success}>
              {active ? "Save for the next start" : "Save and start"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function runStatusText(projectRun: ProjectRun | undefined): string {
  const run = projectRun?.run;
  if (!run) return "Not started yet";
  const since = new Date(run.startedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  if (run.status === "running") return `Running since ${since}`;
  if (run.status === "background") return `Started ${since}; runs until you press Stop`;
  if (run.status === "failed") return `${run.problem ?? "Failed"} (started ${since})`;
  return `Stopped (started ${since})`;
}

export function RunOutputDialog({
  target,
  projectRun,
  busy,
  onToggle,
  onEdit,
  onClose,
}: {
  target: RunDialogTarget;
  projectRun: ProjectRun | undefined;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [output, setOutput] = useState<{ text: string; truncated: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const boxRef = useRef<HTMLPreElement>(null);
  const followRef = useRef(true);
  const live = projectRun?.run?.status === "running";
  const startedAt = projectRun?.run?.startedAt;

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        const next = await rpc.call("run_output", inputOf(target));
        if (cancelled) return;
        setOutput((prev) =>
          prev?.text === next.text && prev.truncated === next.truncated ? prev : next,
        );
        setProblem(null);
      } catch (error) {
        if (!cancelled) setProblem(error instanceof Error ? error.message : String(error));
      }
      if (!cancelled && live) timer = window.setTimeout(load, OUTPUT_REFRESH_MS);
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rpc, target.projectId, target.subprojectPath, live, startedAt]);

  // Stay at the newest line unless the user scrolled up.
  useEffect(() => {
    const box = boxRef.current;
    if (box && followRef.current) box.scrollTop = box.scrollHeight;
  }, [output]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{target.name}: output</DialogTitle>
          <DialogDescription>{runStatusText(projectRun)}</DialogDescription>
        </DialogHeader>
        <pre
          ref={boxRef}
          onScroll={(event) => {
            const box = event.currentTarget;
            followRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
          }}
          className="h-72 min-w-0 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground"
        >
          {problem ?? (output === null ? "Loading…" : output.text || "No output yet")}
        </pre>
        <DialogFooter>
          <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
            Run settings
          </Button>
          <Button type="button" size="sm" disabled={busy} onClick={onToggle}>
            {isActive(projectRun) ? (busy ? "Stopping…" : "Stop") : busy ? "Starting…" : "Start"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
