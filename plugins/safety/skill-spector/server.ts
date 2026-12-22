// SkillSpector backend: keeps the scanner installed and up to date, scans
// skills for the settings page, for other plugins (My BB) and for agents.
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import {
  PluginCliError,
  cliCommand,
  defineCli,
  defineRpcContract,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import { createEngine, releaseSchema } from "./lib/engine";
import { reportSchema, type Report } from "./lib/report";

const SKILL_FOLDERS = [
  join(homedir(), ".agents", "skills"),
  join(homedir(), ".bb", "skills"),
];
const RESULT = "result:";

const resultSchema = z.object({
  name: z.string(),
  path: z.string(),
  report: reportSchema.nullable(),
  error: z.string().nullable(),
});
export type Result = z.infer<typeof resultSchema>;

const statusSchema = z.object({
  /** null until the scanner is installed. */
  engine: z.object({ version: z.string(), commit: z.string() }).nullable(),
  latest: releaseSchema.nullable(),
  updateAvailable: z.boolean(),
  working: z.enum(["install", "scan"]).nullable(),
  error: z.string().nullable(),
});
export type Status = z.infer<typeof statusSchema>;

export const rpcContract = defineRpcContract({
  status: { input: z.null(), output: statusSchema },
  check_updates: { input: z.null(), output: statusSchema },
  /** Installs the newest release, or updates to it; follow `status`. */
  install: { input: z.null(), output: statusSchema },
  /** Scans the skill in this folder on the machine that runs bb. */
  scan: {
    input: z.object({ path: z.string().min(1).max(4096) }),
    output: reportSchema,
  },
  scan_all: { input: z.null(), output: statusSchema },
  results: { input: z.null(), output: z.array(resultSchema) },
});

const message = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

async function listSkills(): Promise<{ name: string; path: string }[]> {
  const found = await Promise.all(
    SKILL_FOLDERS.map(async (folder) => {
      const names = await readdir(folder).catch((): string[] => []);
      const skills = await Promise.all(
        names.map(async (name) => {
          const path = join(folder, name);
          const files = await readdir(path).catch((): string[] => []);
          return files.includes("SKILL.md") ? [{ name, path }] : [];
        }),
      );
      return skills.flat();
    }),
  );
  return found.flat();
}

function printReport(report: Report): string {
  const verdict = {
    safe: "SAFE: nothing serious found",
    caution: "CAUTION: read the findings first",
    danger: "DO NOT INSTALL without the user's OK",
  }[report.verdict];
  const rows = report.findings
    .slice(0, 25)
    .map(
      (f) =>
        `${f.severity.padEnd(8)} ${f.title} (${f.rule}) ${f.file}${f.line === null ? "" : `:${f.line}`} ${JSON.stringify(f.match.slice(0, 100))}`,
    );
  return [
    `${verdict} (risk ${report.score}/100, SkillSpector ${report.engine})`,
    ...(report.complete ? [] : ["Some files could not be checked in full."]),
    ...rows,
    ...(report.total > rows.length ? [`and ${report.total - rows.length} more`] : []),
  ].join("\n");
}

export default function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    checkUpdates: {
      type: "boolean",
      label: "Look for new SkillSpector releases once a day",
      description: "Asks GitHub for the latest release. Updates are installed only when you press Update.",
      default: true,
    },
  });
  const engine = createEngine(bb);
  // What an install that a restart interrupted left behind.
  const cleaned = engine.clean().catch((cause) => bb.log.warn(message(cause)));
  let working: Status["working"] = null;
  let error: string | null = null;
  const changed = () => bb.realtime.publish("changed", null);

  async function status(): Promise<Status> {
    const [current, latest] = await Promise.all([engine.installed(), engine.latest()]);
    return {
      engine: current && { version: current.version, commit: current.commit },
      latest,
      updateAvailable:
        current !== null &&
        latest !== null &&
        engine.isNewer(latest.version, current.version),
      working,
      error,
    };
  }

  /** Long work runs on after the call that started it. */
  async function start(kind: "install" | "scan", work: () => Promise<void>) {
    if (working !== null) return status();
    working = kind;
    error = null;
    changed();
    void work()
      .catch((cause) => {
        error = message(cause);
        bb.log.warn(`${kind} failed: ${error}`);
      })
      .finally(() => {
        working = null;
        changed();
      });
    return status();
  }

  const install = () =>
    start("install", async () => {
      await cleaned;
      await engine.install();
      await engine.clean();
    });

  async function scanAll(): Promise<void> {
    const skills = await listSkills();
    const keep = new Set(skills.map((skill) => RESULT + skill.path));
    for (const key of await bb.storage.kv.list(RESULT)) {
      if (!keep.has(key)) await bb.storage.kv.delete(key);
    }
    await Promise.all(
      skills.map(async ({ name, path }) => {
        const result: Result = await engine.scan(path).then(
          (report) => ({ name, path, report, error: null }),
          (cause) => ({ name, path, report: null, error: message(cause) }),
        );
        await bb.storage.kv.set(RESULT + path, result);
        changed();
      }),
    );
  }

  async function results(): Promise<Result[]> {
    const skills = new Set((await listSkills()).map((skill) => skill.path));
    const all = await Promise.all(
      (await bb.storage.kv.list(RESULT)).map((key) => bb.storage.kv.get(key)),
    );
    return all.flatMap((raw) => {
      const parsed = resultSchema.safeParse(raw);
      return parsed.success && skills.has(parsed.data.path) ? [parsed.data] : [];
    });
  }

  bb.rpc.register(rpcContract, {
    status: () => status(),
    check_updates: async () => {
      await engine.checkLatest();
      changed();
      return status();
    },
    install,
    scan: ({ path }) => {
      if (!isAbsolute(path)) throw new Error("Pass an absolute path.");
      return engine.scan(path);
    },
    scan_all: () => start("scan", scanAll),
    results: () => results(),
  });

  bb.background.schedule("check-updates", "17 10 * * *", async () => {
    if (!(await settings.get()).checkUpdates) return;
    if ((await engine.installed()) === null) return;
    await engine.checkLatest();
    changed();
  });

  const json = { type: "boolean", description: "Emit JSON" } as const;
  bb.cli.register(
    defineCli({
      name: "skill-spector",
      summary: "Scan agent skills for security risks with NVIDIA SkillSpector",
      commands: {
        scan: cliCommand({
          summary: "Scan one skill's folder without running anything in it",
          positionals: [
            { name: "folder", description: "Folder with SKILL.md in it", required: true },
          ],
          options: { json },
          async run(input, ctx) {
            const folder = input.positionals.folder ?? "";
            const path = isAbsolute(folder)
              ? folder
              : resolve(ctx.cwd ?? homedir(), folder);
            const report = await engine.scan(path).catch((cause) => {
              throw new PluginCliError(message(cause), { code: "scan_failed" });
            });
            return {
              exitCode: report.verdict === "danger" ? 1 : 0,
              stdout: input.options.json ? JSON.stringify(report) : printReport(report),
            };
          },
        }),
        status: cliCommand({
          summary: "Show the scanner's version and whether a newer release is out",
          options: { json },
          async run(input) {
            const now = await status();
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify(now)
                : [
                    now.engine
                      ? `SkillSpector ${now.engine.version} (${now.engine.commit.slice(0, 7)})`
                      : "The scanner is not installed.",
                    now.latest ? `Latest release: ${now.latest.version}` : "",
                    now.working ? `Working: ${now.working}` : "",
                    now.error ? `Last error: ${now.error}` : "",
                  ]
                    .filter((row) => row !== "")
                    .join("\n"),
            };
          },
        }),
        install: cliCommand({
          summary: "Install the newest release of the scanner, or update to it",
          async run() {
            await install();
            return { exitCode: 0, stdout: "Started. Follow it with: bb skill-spector status" };
          },
        }),
      },
    }),
  );
}
