import { useCallback, useEffect, useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import { errorText } from "@/components/shared";
import { Button } from "@/components/ui/button";
import type { ScanReport } from "@/lib/skill-scan";
import { cn } from "@/lib/utils";

export type ScanTarget =
  | { kind: "github"; id: string; path: string }
  | { kind: "registry"; source: string; skillId: string }
  | { kind: "installed"; filePath: string };

type State =
  /** off: the SkillSpector plugin is not there, so nothing shows. */
  | { step: "off" }
  | { step: "running" }
  | { step: "failed"; error: string }
  | { step: "done"; report: ScanReport };

/** Checks a skill as soon as it is shown. */
export function useSkillCheck(target: ScanTarget) {
  const rpc = useRpc<typeof rpcContract>();
  const [state, setState] = useState<State>({ step: "running" });
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify(target);
  useEffect(() => {
    let current = true;
    setState({ step: "running" });
    rpc.call("scan_skill", JSON.parse(key) as ScanTarget).then(
      (report) => {
        if (!current) return;
        setState(report === null ? { step: "off" } : { step: "done", report });
      },
      (cause) => {
        if (current) setState({ step: "failed", error: errorText(cause) });
      },
    );
    return () => {
      current = false;
    };
  }, [rpc, key, attempt]);
  return {
    state,
    retry: useCallback(() => setAttempt((count) => count + 1), []),
    running: state.step === "running",
    /** Installing now means going past a warning. */
    warned:
      state.step === "failed" ||
      (state.step === "done" && state.report.verdict !== "safe"),
  };
}

const VERDICTS = {
  safe: "Nothing serious found",
  caution: "Check the findings first",
  danger: "The scanner advises against this skill",
} as const;

export function SkillCheck({
  check: { state, retry },
}: {
  check: ReturnType<typeof useSkillCheck>;
}) {
  const [open, setOpen] = useState(false);
  if (state.step === "off") return null;
  const report = state.step === "done" ? state.report : null;
  return (
    <div
      role="status"
      className={cn(
        "rounded-md border px-3 py-2 text-xs",
        report?.verdict === "danger" ? "border-destructive/50" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              "text-sm",
              report?.verdict === "danger" && "text-destructive",
            )}
          >
            {report
              ? VERDICTS[report.verdict]
              : state.step === "running"
                ? "Checking for security risks…"
                : "The security check did not finish"}
          </div>
          <div className="break-words text-muted-foreground">
            {report
              ? `SkillSpector ${report.engine} · risk ${report.score}/100${report.complete ? "" : " · some files not checked in full"}`
              : state.step === "failed"
                ? state.error
                : "Its files are read, not run."}
          </div>
        </div>
        {state.step === "failed" ? (
          <Button variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        ) : null}
        {report && report.total > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open
              ? "Hide"
              : `${report.total} ${report.total === 1 ? "finding" : "findings"}`}
          </Button>
        ) : null}
      </div>
      {open && report ? (
        <ul className="mt-2 max-h-56 space-y-3 overflow-y-auto border-t border-border pt-2">
          {report.findings.map((item, index) => (
            <li key={index} className="min-w-0">
              <div className="flex flex-wrap gap-x-2">
                <span
                  className={cn(
                    "font-medium",
                    (item.severity === "HIGH" || item.severity === "CRITICAL") &&
                      "text-destructive",
                  )}
                >
                  {item.severity.toLowerCase()}
                </span>
                <span>{item.title}</span>
                <span className="break-all font-mono text-muted-foreground">
                  {item.file}
                  {item.line === null ? "" : `:${item.line}`}
                </span>
              </div>
              {item.match ? (
                <p className="mt-0.5 line-clamp-2 break-all font-mono text-muted-foreground">
                  {item.match}
                </p>
              ) : null}
              <p className="mt-0.5 break-words text-muted-foreground">
                {item.explanation}
              </p>
            </li>
          ))}
          {report.total > report.findings.length ? (
            <li className="text-muted-foreground">
              And {report.total - report.findings.length} more.
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

/** The Security tab of an installed skill. */
export function InstalledSkillCheck({ filePath }: { filePath: string }) {
  return <SkillCheck check={useSkillCheck({ kind: "installed", filePath })} />;
}
