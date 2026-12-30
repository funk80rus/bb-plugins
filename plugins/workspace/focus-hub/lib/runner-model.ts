import { z } from "zod";

const insidePath = (message: string) =>
  z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (value) => !/^([/\\~]|[a-z]:)/i.test(value) && !value.split(/[/\\]/).includes(".."),
      message,
    );

export const subprojectPathSchema = insidePath("Use a subproject inside the project");

export const runConfigSchema = z.object({
  command: z.string().trim().min(1).max(4000),
  /** Runs before the project is stopped; needed when `command` returns at once. */
  stopCommand: z.string().trim().min(1).max(4000).nullable(),
  /** Folder inside the project (or inside the subproject); null for its own folder. */
  folder: insidePath("Use a folder inside the project").nullable(),
});
export type RunConfig = z.infer<typeof runConfigSchema>;

export const runRecordSchema = z.object({
  terminalId: z.string(),
  hostId: z.string(),
  startedAt: z.number(),
  status: z.enum(["running", "background", "stopped", "failed"]),
  /** Why it failed, in words; null otherwise. */
  problem: z.string().nullable(),
});
export type RunRecord = z.infer<typeof runRecordSchema>;

export interface TerminalFacts {
  status: "starting" | "running" | "exited" | "disconnected";
  exitCode: number | null;
  closeReason: string | null;
}

/** What a run became, given its terminal (null when bb no longer knows it). */
export function nextRun(run: RunRecord, terminal: TerminalFacts | null, hasStopCommand: boolean): RunRecord {
  if (run.status !== "running") return run;
  if (terminal === null) {
    return { ...run, status: "failed", problem: "Interrupted: its terminal is gone" };
  }
  // A disconnected terminal can come back, so it is not a failure yet.
  if (terminal.status !== "exited") return run;
  if (terminal.closeReason === "user") return { ...run, status: "stopped", problem: null };
  if (terminal.closeReason !== "process-exit") {
    return { ...run, status: "failed", problem: "Interrupted: bb or the computer was restarted" };
  }
  if (terminal.exitCode === 0) {
    return { ...run, status: hasStopCommand ? "background" : "stopped", problem: null };
  }
  return {
    ...run,
    status: "failed",
    problem: terminal.exitCode === null ? "Stopped by itself" : `Stopped by itself with code ${terminal.exitCode}`,
  };
}

export const isActive = (run: Pick<RunRecord, "status"> | null | undefined): boolean =>
  run?.status === "running" || run?.status === "background";

/** Terminal output as plain text: no colors, and a redrawn line only once. */
export function plainOutput(raw: string): string {
  return raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[()][0-9A-Za-z]/g, "")
    .replace(/\x1b[@-Z\\^_=>78]/g, "")
    .replace(/\r+\n/g, "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r") + 1))
    .join("\n")
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    .trimEnd();
}
