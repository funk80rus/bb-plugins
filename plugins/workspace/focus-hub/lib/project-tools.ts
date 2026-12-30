import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { hostContract, subprojectSchema, subprojectScanSchema } from "../host-contract";
import {
  isActive,
  nextRun,
  plainOutput,
  runConfigSchema,
  runRecordSchema,
  type RunConfig,
  type RunRecord,
} from "./runner-model";

const RUNS_CHANGED = "runs-changed";
const CONFIGS_KEY = "run_configs";
const RUNS_KEY = "runs";
const HIDDEN_KEY = "hidden_subprojects";
const WATCH_MS = 3_000;
const STOP_COMMAND_TIMEOUT_MS = 90_000;
const OUTPUT_TAIL_BYTES = 128 * 1024;
const CHECK_TIMEOUT_MS = 10 * 60_000;
const TERMINAL_SIZE = { cols: 160, rows: 48 };

const projectRunSchema = z.object({
  config: runConfigSchema.nullable(),
  run: runRecordSchema
    .pick({ status: true, startedAt: true, problem: true })
    .nullable(),
});
export type ProjectRun = z.infer<typeof projectRunSchema>;

const byProject = z.object({ projectId: z.string().min(1) });

export const projectToolsContract = defineRpcContract({
  runs_list: {
    input: z.null(),
    output: z.object({ projects: z.record(z.string(), projectRunSchema) }),
  },
  run_configure: {
    input: byProject.extend({ config: runConfigSchema.nullable() }),
    output: projectRunSchema,
  },
  run_start: { input: byProject, output: projectRunSchema },
  run_stop: { input: byProject, output: projectRunSchema },
  run_output: {
    input: byProject,
    output: z.object({ text: z.string(), truncated: z.boolean() }),
  },
  subprojects_list: {
    input: byProject.extend({ check: z.boolean() }),
    output: subprojectScanSchema.extend({ hidden: z.array(z.string()) }),
  },
  subproject_update: {
    input: byProject.extend({ path: z.string().min(1), allowUntracked: z.boolean() }),
    output: subprojectSchema,
  },
  subproject_hide: {
    input: byProject.extend({ path: z.string().min(1), hidden: z.boolean() }),
    output: z.object({ hidden: z.array(z.string()) }),
  },
});

const configsSchema = z.record(z.string(), runConfigSchema);
const runsSchema = z.record(z.string(), runRecordSchema);
const hiddenSchema = z.record(z.string(), z.array(z.string()));

const isNotFound = (cause: unknown) =>
  typeof cause === "object" && cause !== null && (cause as { status?: unknown }).status === 404;

/** Starting and stopping projects, and the repositories inside them. */
export function createProjectTools(bb: BbPluginApi) {
  const host = bb.hosts.experimental_client({ contract: hostContract });

  // One queue per project, so a double click cannot start it twice.
  const queues = new Map<string, Promise<unknown>>();
  function inOrder<T>(key: string, work: () => Promise<T>): Promise<T> {
    const result = (queues.get(key) ?? Promise.resolve()).then(work, work);
    queues.set(key, result.catch(() => undefined));
    return result;
  }

  async function read<T extends z.ZodType>(key: string, schema: T): Promise<z.infer<T>> {
    const parsed = schema.safeParse((await bb.storage.kv.get<unknown>(key)) ?? {});
    return parsed.success ? parsed.data : schema.parse({});
  }

  async function writeEntry<T extends z.ZodType<Record<string, unknown>>>(
    key: string,
    schema: T,
    projectId: string,
    value: z.infer<T>[string] | null,
  ): Promise<void> {
    await inOrder(`kv:${key}`, async () => {
      const next: Record<string, unknown> = { ...(await read(key, schema)) };
      if (value === null) delete next[projectId];
      else next[projectId] = value;
      await bb.storage.kv.set(key, next);
    });
  }

  async function saveRun(projectId: string, run: RunRecord): Promise<void> {
    await writeEntry(RUNS_KEY, runsSchema, projectId, run);
    bb.realtime.publish(RUNS_CHANGED, null);
  }

  async function projectRun(
    projectId: string,
  ): Promise<{ config: RunConfig | null; run: RunRecord | null }> {
    const [configs, runs] = await Promise.all([
      read(CONFIGS_KEY, configsSchema),
      read(RUNS_KEY, runsSchema),
    ]);
    return { config: configs[projectId] ?? null, run: runs[projectId] ?? null };
  }

  async function projectFolder(projectId: string): Promise<{ hostId: string; path: string }> {
    const project = await bb.sdk.projects.get({ projectId });
    const folders = project.sources.filter((source) => source.type === "local_path");
    const source = folders.find((item) => item.isDefault) ?? folders[0];
    if (!source) throw new Error("This project has no folder on a computer.");
    return { hostId: source.hostId, path: source.path };
  }

  async function terminalOf(run: RunRecord) {
    try {
      return await bb.sdk.terminals.get({ terminalId: run.terminalId });
    } catch (cause) {
      if (isNotFound(cause)) return null;
      throw cause;
    }
  }

  async function openTerminal(
    config: RunConfig,
    where: { hostId: string; path: string },
    command: string,
    title: string,
  ) {
    return bb.sdk.terminals.create({
      ...TERMINAL_SIZE,
      scope: {
        kind: "host_path",
        hostId: where.hostId,
        cwd: config.folder ? `${where.path.replace(/[/\\]+$/, "")}/${config.folder}` : where.path,
      },
      start: { mode: "command", command },
      title,
    });
  }

  async function outputOf(terminalId: string) {
    const output = await bb.sdk.terminals.output({ terminalId, tailBytes: OUTPUT_TAIL_BYTES });
    const bytes = Buffer.concat(output.chunks.map((chunk) => Buffer.from(chunk.dataBase64, "base64")));
    return { text: plainOutput(bytes.toString("utf8")), truncated: output.truncated };
  }

  /** Bring one stored run up to date with its terminal. */
  async function refresh(projectId: string): Promise<RunRecord | null> {
    const { config, run } = await projectRun(projectId);
    if (!run || run.status !== "running") return run;
    const next = nextRun(run, await terminalOf(run), Boolean(config?.stopCommand));
    if (next !== run) await saveRun(projectId, next);
    return next;
  }

  /** Projects left "in the background" did not survive a restart of the computer. */
  async function forgetBeforeBoot(): Promise<void> {
    for (const [projectId, run] of Object.entries(await read(RUNS_KEY, runsSchema))) {
      if (run.status !== "background") continue;
      const { bootedAt } = await host.call("bootedAt", null, { hostId: run.hostId });
      if (run.startedAt < bootedAt) await saveRun(projectId, { ...run, status: "stopped", problem: null });
    }
  }

  /** True once a project deleted from bb is stopped and its settings are gone. */
  async function forgetDeleted(projectId: string): Promise<boolean> {
    try {
      await bb.sdk.projects.get({ projectId });
      return false;
    } catch (cause) {
      if (!isNotFound(cause)) throw cause;
    }
    const { run } = await projectRun(projectId);
    if (run?.status === "running") {
      await bb.sdk.terminals.close({ terminalId: run.terminalId, mode: "force" }).catch((cause) => {
        if (!isNotFound(cause)) throw cause;
      });
    }
    await writeEntry(RUNS_KEY, runsSchema, projectId, null);
    await writeEntry(CONFIGS_KEY, configsSchema, projectId, null);
    await writeEntry(HIDDEN_KEY, hiddenSchema, projectId, null);
    bb.realtime.publish(RUNS_CHANGED, null);
    return true;
  }

  async function start(projectId: string): Promise<void> {
    const { config } = await projectRun(projectId);
    if (!config) throw new Error("Set a start command first.");
    if (isActive(await refresh(projectId))) return;
    const [where, project] = await Promise.all([
      projectFolder(projectId),
      bb.sdk.projects.get({ projectId }),
    ]);
    const terminal = await openTerminal(config, where, config.command, `Run ${project.name}`.slice(0, 80));
    await saveRun(projectId, {
      terminalId: terminal.id,
      hostId: where.hostId,
      startedAt: Date.now(),
      status: "running",
      problem: null,
    });
    wake();
  }

  async function runStopCommand(projectId: string, config: RunConfig, command: string): Promise<void> {
    const terminal = await openTerminal(config, await projectFolder(projectId), command, "Stop project");
    const deadline = Date.now() + STOP_COMMAND_TIMEOUT_MS;
    let session = terminal;
    while (session.status !== "exited") {
      if (Date.now() > deadline) {
        await bb.sdk.terminals.close({ terminalId: terminal.id, mode: "force" });
        throw new Error("The stop command did not finish in 90 seconds.");
      }
      await new Promise((done) => setTimeout(done, 300));
      session = await bb.sdk.terminals.get({ terminalId: terminal.id });
    }
    if (session.exitCode !== 0) {
      const { text } = await outputOf(terminal.id);
      throw new Error(`The stop command failed: ${text.slice(-400) || `code ${session.exitCode}`}`);
    }
  }

  async function stop(projectId: string): Promise<void> {
    const run = await refresh(projectId);
    if (!run || !isActive(run)) return;
    const { config } = await projectRun(projectId);
    let failure: unknown = null;
    if (config?.stopCommand) {
      await runStopCommand(projectId, config, config.stopCommand).catch((cause) => {
        failure = cause;
      });
    }
    if (run.status === "running") {
      // Ends the command and everything it started.
      await bb.sdk.terminals.close({ terminalId: run.terminalId, mode: "force" }).catch((cause) => {
        if (!isNotFound(cause)) throw cause;
      });
    } else if (failure) {
      // Only the stop command could end it, so it is still running.
      throw failure;
    }
    await saveRun(projectId, { ...run, status: "stopped", problem: null });
    if (failure) throw failure;
  }

  // Looks at the terminals only while a project runs.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  function wake(): void {
    if (disposed || timer !== null) return;
    timer = setTimeout(() => {
      void (async () => {
        let watching = false;
        try {
          for (const [projectId, run] of Object.entries(await read(RUNS_KEY, runsSchema))) {
            if (run.status !== "running") continue;
            watching = true;
            await inOrder(projectId, async () => {
              if (!(await forgetDeleted(projectId))) await refresh(projectId);
            });
          }
        } catch (cause) {
          bb.log.warn(`Could not check running projects: ${cause instanceof Error ? cause.message : String(cause)}`);
          watching = true;
        }
        timer = null;
        if (watching) wake();
      })();
    }, WATCH_MS);
  }

  async function tidy(): Promise<void> {
    const known = await Promise.all([
      read(CONFIGS_KEY, configsSchema),
      read(RUNS_KEY, runsSchema),
      read(HIDDEN_KEY, hiddenSchema),
    ]);
    for (const projectId of new Set(known.flatMap((entries) => Object.keys(entries)))) {
      await inOrder(projectId, () => forgetDeleted(projectId));
    }
    await forgetBeforeBoot();
  }

  bb.background.service("running-projects", {
    async start(signal) {
      await tidy().catch((cause) => bb.log.warn(`Could not tidy up project runs: ${String(cause)}`));
      wake();
      await new Promise<void>((done) => {
        if (signal.aborted) done();
        else signal.addEventListener("abort", () => done(), { once: true });
      });
    },
  });

  async function hiddenPaths(projectId: string): Promise<string[]> {
    return (await read(HIDDEN_KEY, hiddenSchema))[projectId] ?? [];
  }

  type Input<M extends keyof typeof projectToolsContract> = z.infer<(typeof projectToolsContract)[M]["input"]>;

  return {
    handlers: {
      runs_list: async () => {
        const [configs, runs] = await Promise.all([
          read(CONFIGS_KEY, configsSchema),
          read(RUNS_KEY, runsSchema),
        ]);
        const projects: Record<string, ProjectRun> = {};
        for (const id of new Set([...Object.keys(configs), ...Object.keys(runs)])) {
          projects[id] = { config: configs[id] ?? null, run: runs[id] ?? null };
        }
        return { projects };
      },
      run_configure: ({ projectId, config }: Input<"run_configure">) =>
        inOrder(projectId, async () => {
          if (config === null && isActive(await refresh(projectId))) {
            throw new Error("Stop the project before removing its command.");
          }
          await writeEntry(CONFIGS_KEY, configsSchema, projectId, config);
          bb.realtime.publish(RUNS_CHANGED, null);
          return projectRun(projectId);
        }),
      run_start: ({ projectId }: Input<"run_start">) =>
        inOrder(projectId, async () => {
          await start(projectId);
          return projectRun(projectId);
        }),
      run_stop: ({ projectId }: Input<"run_stop">) =>
        inOrder(projectId, async () => {
          await stop(projectId);
          return projectRun(projectId);
        }),
      run_output: async ({ projectId }: Input<"run_output">) => {
        const { run } = await projectRun(projectId);
        if (!run) return { text: "", truncated: false };
        return outputOf(run.terminalId).catch((cause) => {
          if (isNotFound(cause)) return { text: "", truncated: false };
          throw cause;
        });
      },
      subprojects_list: async ({ projectId, check }: Input<"subprojects_list">) => {
        const { hostId, path } = await projectFolder(projectId);
        const [scan, hidden] = await Promise.all([
          host.call("scan", { root: path, fetch: check }, { hostId, timeoutMs: CHECK_TIMEOUT_MS }),
          hiddenPaths(projectId),
        ]);
        return { ...scan, hidden };
      },
      subproject_update: ({ projectId, path, allowUntracked }: Input<"subproject_update">) =>
        inOrder(`subprojects:${projectId}`, async () => {
          const folder = await projectFolder(projectId);
          return host.call(
            "update",
            { root: folder.path, path, allowUntracked },
            { hostId: folder.hostId, timeoutMs: 2 * CHECK_TIMEOUT_MS },
          );
        }),
      subproject_hide: ({ projectId, path, hidden }: Input<"subproject_hide">) =>
        inOrder(`hidden:${projectId}`, async () => {
          const paths = new Set(await hiddenPaths(projectId));
          if (hidden) paths.add(path);
          else paths.delete(path);
          await writeEntry(HIDDEN_KEY, hiddenSchema, projectId, paths.size > 0 ? [...paths] : null);
          return { hidden: [...paths] };
        }),
    },
    dispose() {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
    },
  };
}
