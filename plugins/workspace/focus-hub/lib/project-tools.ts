import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { hostContract, subprojectSchema, subprojectScanSchema } from "../host-contract";
import {
  isActive,
  nextRun,
  plainOutput,
  runConfigSchema,
  runRecordSchema,
  subprojectPathSchema,
  type RunConfig,
  type RunRecord,
} from "./runner-model";

const RUNS_CHANGED = "runs-changed";
const CONFIGS_KEY = "run_configs";
const RUNS_KEY = "runs";
const SUB_CONFIGS_KEY = "sub_run_configs";
const SUB_RUNS_KEY = "sub_runs";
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
const runTargetInput = byProject.extend({
  subprojectPath: subprojectPathSchema.nullable().optional(),
});

export const projectToolsContract = defineRpcContract({
  runs_list: {
    input: z.null(),
    output: z.object({ projects: z.record(z.string(), projectRunSchema) }),
  },
  subproject_runs_list: {
    input: byProject,
    output: z.object({ runs: z.record(z.string(), projectRunSchema) }),
  },
  run_configure: {
    input: runTargetInput.extend({ config: runConfigSchema.nullable() }),
    output: projectRunSchema,
  },
  run_start: { input: runTargetInput, output: projectRunSchema },
  run_stop: { input: runTargetInput, output: projectRunSchema },
  run_output: {
    input: runTargetInput,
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
const subConfigsSchema = z.record(z.string(), z.record(z.string(), runConfigSchema));
const subRunsSchema = z.record(z.string(), z.record(z.string(), runRecordSchema));
const hiddenSchema = z.record(z.string(), z.array(z.string()));

type SubMap<T> = Record<string, Record<string, T>>;

interface RunTarget {
  projectId: string;
  subprojectPath: string | null;
}

const targetOf = (input: { projectId: string; subprojectPath?: string | null }): RunTarget => ({
  projectId: input.projectId,
  subprojectPath: input.subprojectPath ?? null,
});

const isNotFound = (cause: unknown) =>
  typeof cause === "object" && cause !== null && (cause as { status?: unknown }).status === 404;

/** Starting and stopping projects, and the repositories inside them. */
export function createProjectTools(bb: BbPluginApi) {
  const host = bb.hosts.experimental_client({ contract: hostContract });

  // One queue per target, so a double click cannot start it twice.
  const queues = new Map<string, Promise<unknown>>();
  function inOrder<T>(key: string, work: () => Promise<T>): Promise<T> {
    const result = (queues.get(key) ?? Promise.resolve()).then(work, work);
    queues.set(key, result.catch(() => undefined));
    return result;
  }

  const targetQueueKey = (target: RunTarget) =>
    target.subprojectPath === null ? target.projectId : `sub:${target.projectId}:${target.subprojectPath}`;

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

  async function mutateSubMap<T>(
    key: string,
    schema: z.ZodType<SubMap<T>>,
    update: (current: SubMap<T>) => SubMap<T>,
  ): Promise<void> {
    await inOrder(`kv:${key}`, async () => {
      await bb.storage.kv.set(key, update(await read(key, schema)));
    });
  }

  async function writeSubEntry<T>(
    key: string,
    schema: z.ZodType<SubMap<T>>,
    projectId: string,
    path: string,
    value: T | null,
  ): Promise<void> {
    await mutateSubMap(key, schema, (all) => {
      const next = { ...all };
      const entries = { ...(next[projectId] ?? {}) };
      if (value === null) delete entries[path];
      else entries[path] = value;
      if (Object.keys(entries).length > 0) next[projectId] = entries;
      else delete next[projectId];
      return next;
    });
  }

  async function deleteSubProjectEntry<T>(
    key: string,
    schema: z.ZodType<SubMap<T>>,
    projectId: string,
  ): Promise<void> {
    await mutateSubMap(key, schema, (all) => {
      const next = { ...all };
      delete next[projectId];
      return next;
    });
  }

  async function saveTargetConfig(target: RunTarget, config: RunConfig | null): Promise<void> {
    if (target.subprojectPath === null) {
      await writeEntry(CONFIGS_KEY, configsSchema, target.projectId, config);
    } else {
      await writeSubEntry(
        SUB_CONFIGS_KEY,
        subConfigsSchema,
        target.projectId,
        target.subprojectPath,
        config,
      );
    }
  }

  async function saveRun(target: RunTarget, run: RunRecord): Promise<void> {
    if (target.subprojectPath === null) {
      await writeEntry(RUNS_KEY, runsSchema, target.projectId, run);
    } else {
      await writeSubEntry(SUB_RUNS_KEY, subRunsSchema, target.projectId, target.subprojectPath, run);
    }
    bb.realtime.publish(RUNS_CHANGED, null);
  }

  async function projectRun(target: RunTarget): Promise<{
    config: RunConfig | null;
    run: RunRecord | null;
  }> {
    if (target.subprojectPath === null) {
      const [configs, runs] = await Promise.all([
        read(CONFIGS_KEY, configsSchema),
        read(RUNS_KEY, runsSchema),
      ]);
      return { config: configs[target.projectId] ?? null, run: runs[target.projectId] ?? null };
    }
    const [configs, runs] = await Promise.all([
      read(SUB_CONFIGS_KEY, subConfigsSchema),
      read(SUB_RUNS_KEY, subRunsSchema),
    ]);
    return {
      config: configs[target.projectId]?.[target.subprojectPath] ?? null,
      run: runs[target.projectId]?.[target.subprojectPath] ?? null,
    };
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
    target: RunTarget,
  ) {
    const parts = [where.path.replace(/[/\\]+$/, "")];
    if (target.subprojectPath !== null) parts.push(target.subprojectPath);
    if (config.folder) parts.push(config.folder);
    return bb.sdk.terminals.create({
      ...TERMINAL_SIZE,
      scope: {
        kind: "host_path",
        hostId: where.hostId,
        cwd: parts.join("/"),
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
  async function refresh(target: RunTarget): Promise<RunRecord | null> {
    const { config, run } = await projectRun(target);
    if (!run || run.status !== "running") return run;
    const next = nextRun(run, await terminalOf(run), Boolean(config?.stopCommand));
    if (next !== run) await saveRun(target, next);
    return next;
  }

  /** Projects left "in the background" did not survive a restart of the computer. */
  async function forgetBeforeBoot(): Promise<void> {
    const [runs, subRuns] = await Promise.all([
      read(RUNS_KEY, runsSchema),
      read(SUB_RUNS_KEY, subRunsSchema),
    ]);
    const entries: Array<[RunTarget, RunRecord]> = [
      ...Object.entries(runs).map(
        ([projectId, run]) => [{ projectId, subprojectPath: null }, run] as [RunTarget, RunRecord],
      ),
      ...Object.entries(subRuns).flatMap(([projectId, byPath]) =>
        Object.entries(byPath).map(
          ([path, run]) =>
            [{ projectId, subprojectPath: path }, run] as [RunTarget, RunRecord],
        ),
      ),
    ];
    for (const [target, run] of entries) {
      if (run.status !== "background") continue;
      const { bootedAt } = await host.call("bootedAt", null, { hostId: run.hostId });
      if (run.startedAt < bootedAt) await saveRun(target, { ...run, status: "stopped", problem: null });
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
    const close = async (run: RunRecord | null | undefined) => {
      if (run?.status !== "running") return;
      await bb.sdk.terminals.close({ terminalId: run.terminalId, mode: "force" }).catch((cause) => {
        if (!isNotFound(cause)) throw cause;
      });
    };
    const [projectRunData, subRuns] = await Promise.all([
      projectRun({ projectId, subprojectPath: null }),
      read(SUB_RUNS_KEY, subRunsSchema),
    ]);
    await close(projectRunData.run);
    for (const run of Object.values(subRuns[projectId] ?? {})) await close(run);
    await writeEntry(RUNS_KEY, runsSchema, projectId, null);
    await writeEntry(CONFIGS_KEY, configsSchema, projectId, null);
    await writeEntry(HIDDEN_KEY, hiddenSchema, projectId, null);
    await deleteSubProjectEntry(SUB_RUNS_KEY, subRunsSchema, projectId);
    await deleteSubProjectEntry(SUB_CONFIGS_KEY, subConfigsSchema, projectId);
    bb.realtime.publish(RUNS_CHANGED, null);
    return true;
  }

  async function start(target: RunTarget): Promise<void> {
    const { config } = await projectRun(target);
    if (!config) throw new Error("Set a start command first.");
    if (isActive(await refresh(target))) return;
    const [where, project] = await Promise.all([
      projectFolder(target.projectId),
      bb.sdk.projects.get({ projectId: target.projectId }),
    ]);
    const name =
      target.subprojectPath === null
        ? project.name
        : (target.subprojectPath.split(/[/\\]/).pop() ?? target.subprojectPath);
    const terminal = await openTerminal(
      config,
      where,
      config.command,
      `Run ${name}`.slice(0, 80),
      target,
    );
    await saveRun(target, {
      terminalId: terminal.id,
      hostId: where.hostId,
      startedAt: Date.now(),
      status: "running",
      problem: null,
    });
    wake();
  }

  async function runStopCommand(target: RunTarget, config: RunConfig, command: string): Promise<void> {
    const terminal = await openTerminal(
      config,
      await projectFolder(target.projectId),
      command,
      "Stop project",
      target,
    );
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

  async function stop(target: RunTarget): Promise<void> {
    const run = await refresh(target);
    if (!run || !isActive(run)) return;
    const { config } = await projectRun(target);
    let failure: unknown = null;
    if (config?.stopCommand) {
      await runStopCommand(target, config, config.stopCommand).catch((cause) => {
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
    await saveRun(target, { ...run, status: "stopped", problem: null });
    if (failure) throw failure;
  }

  // Looks at the terminals only while a target runs.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  const stopWatching = () => {
    disposed = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  function wake(): void {
    if (disposed || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      if (disposed) return;
      void (async () => {
        let watching = false;
        try {
          const [runs, subRuns] = await Promise.all([
            read(RUNS_KEY, runsSchema),
            read(SUB_RUNS_KEY, subRunsSchema),
          ]);
          const entries: Array<[RunTarget, RunRecord]> = [
            ...Object.entries(runs).map(
              ([projectId, run]) =>
                [{ projectId, subprojectPath: null }, run] as [RunTarget, RunRecord],
            ),
            ...Object.entries(subRuns).flatMap(([projectId, byPath]) =>
              Object.entries(byPath).map(
                ([path, run]) =>
                  [{ projectId, subprojectPath: path }, run] as [RunTarget, RunRecord],
              ),
            ),
          ];
          for (const [target, run] of entries) {
            if (run.status !== "running") continue;
            watching = true;
            await inOrder(targetQueueKey(target), async () => {
              if (!(await forgetDeleted(target.projectId))) await refresh(target);
            });
          }
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause);
          bb.log.warn(`Could not check running projects: ${message}`);
          // A stale handle belongs to a service that was replaced; stop instead of retrying forever.
          const stale = /stale API handle/.test(message);
          watching = !stale;
        }
        if (!disposed && watching) wake();
      })();
    }, WATCH_MS);
  }

  async function tidy(): Promise<void> {
    const known = await Promise.all([
      read(CONFIGS_KEY, configsSchema),
      read(RUNS_KEY, runsSchema),
      read(SUB_CONFIGS_KEY, subConfigsSchema),
      read(SUB_RUNS_KEY, subRunsSchema),
      read(HIDDEN_KEY, hiddenSchema),
    ]);
    for (const projectId of new Set(known.flatMap((entries) => Object.keys(entries)))) {
      await inOrder(projectId, () => forgetDeleted(projectId));
    }
    await forgetBeforeBoot();
  }

  bb.background.service("running-projects", {
    async start(signal) {
      if (signal.aborted) stopWatching();
      else signal.addEventListener("abort", stopWatching, { once: true });
      await tidy().catch((cause) => bb.log.warn(`Could not tidy up project runs: ${String(cause)}`));
      if (!signal.aborted) wake();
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
      subproject_runs_list: async ({ projectId }: Input<"subproject_runs_list">) => {
        const [configs, runs] = await Promise.all([
          read(SUB_CONFIGS_KEY, subConfigsSchema),
          read(SUB_RUNS_KEY, subRunsSchema),
        ]);
        const paths = new Set([
          ...Object.keys(configs[projectId] ?? {}),
          ...Object.keys(runs[projectId] ?? {}),
        ]);
        const result: Record<string, ProjectRun> = {};
        for (const path of paths) {
          result[path] = {
            config: configs[projectId]?.[path] ?? null,
            run: runs[projectId]?.[path] ?? null,
          };
        }
        return { runs: result };
      },
      run_configure: ({ projectId, subprojectPath, config }: Input<"run_configure">) => {
        const target = targetOf({ projectId, subprojectPath });
        return inOrder(targetQueueKey(target), async () => {
          if (config === null && isActive(await refresh(target))) {
            throw new Error("Stop the project before removing its command.");
          }
          await saveTargetConfig(target, config);
          bb.realtime.publish(RUNS_CHANGED, null);
          return projectRun(target);
        });
      },
      run_start: ({ projectId, subprojectPath }: Input<"run_start">) => {
        const target = targetOf({ projectId, subprojectPath });
        return inOrder(targetQueueKey(target), async () => {
          await start(target);
          return projectRun(target);
        });
      },
      run_stop: ({ projectId, subprojectPath }: Input<"run_stop">) => {
        const target = targetOf({ projectId, subprojectPath });
        return inOrder(targetQueueKey(target), async () => {
          await stop(target);
          return projectRun(target);
        });
      },
      run_output: async ({ projectId, subprojectPath }: Input<"run_output">) => {
        const target = targetOf({ projectId, subprojectPath });
        const { run } = await projectRun(target);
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
