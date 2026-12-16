// Versions of the MCP servers installed on this machine, and whether newer ones
// are out. Local servers are listed in ~/.agents/mcp/servers.json; the rest of
// bb's connections come with an app or run elsewhere and update by themselves.
import { execFile } from "node:child_process";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const run = promisify(execFile);
export const MCP_ROOT = join(homedir(), ".agents/mcp");
const ROOT = MCP_ROOT;
const KEY = "mcpUpdates";
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

export const mcpServerSchema = z.object({
  name: z.string(),
  /** local: installed in ~/.agents/mcp; app: ships with an app; remote. */
  kind: z.enum(["local", "app", "remote"]),
  installed: z.string().nullable(),
  latest: z.string().nullable(),
  outdated: z.boolean(),
  /** Where the latest version is looked up, or what updates the server. */
  source: z.string().nullable(),
  path: z.string().nullable(),
  error: z.string().nullable(),
});
export type McpServer = z.infer<typeof mcpServerSchema>;
export const mcpUpdatesSchema = z.object({
  checkedAt: z.number(),
  servers: z.array(mcpServerSchema),
});
export type McpUpdates = z.infer<typeof mcpUpdatesSchema>;

const configSchema = z.object({
  mcpServers: z.record(
    z.string(),
    z.object({
      command: z.string(),
      /** Where to look for new versions when the install does not say. */
      updates: z
        .object({
          git: z.string().url().optional(),
          pypi: z.string().optional(),
        })
        .optional(),
    }),
  ),
});

async function git(args: string[]): Promise<string> {
  const { stdout } = await run("git", args, {
    timeout: 20_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout.trim();
}

const numbers = (version: string) =>
  (version.match(/\d+/g) ?? []).slice(0, 4).map(Number);

function compare(a: string, b: string): number {
  const x = numbers(a);
  const y = numbers(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** The newest release tag, pre-releases left out. */
async function latestTag(url: string): Promise<string> {
  const tags = (await git(["ls-remote", "--tags", "--refs", "--", url]))
    .split("\n")
    .map((line) => line.split("refs/tags/")[1] ?? "")
    .filter((tag) => /^v?\d+(\.\d+)+$/.test(tag))
    .sort(compare);
  // Where releases are "v1.2.3", a bare number is some other kind of tag.
  const marked = tags.filter((tag) => tag.startsWith("v"));
  const last = (marked.length > 0 ? marked : tags).at(-1);
  if (last === undefined) throw new Error("no release tags");
  return last;
}

async function latestPypi(name: string): Promise<string> {
  const response = await fetch(
    `https://pypi.org/pypi/${encodeURIComponent(name)}/json`,
    { signal: AbortSignal.timeout(20_000) },
  );
  if (!response.ok) throw new Error(`PyPI answered ${response.status}`);
  return z
    .object({ info: z.object({ version: z.string() }) })
    .parse(await response.json()).info.version;
}

const flat = (name: string) => name.toLowerCase().replaceAll(/[-_.]+/g, "_");

/** The package installed in a server's venv. */
async function venvPackage(folder: string, name: string) {
  const lib = join(folder, ".venv/lib");
  for (const python of await readdir(lib).catch(() => [])) {
    const site = join(lib, python, "site-packages");
    for (const entry of await readdir(site).catch(() => [])) {
      const match = /^(.+)-([^-]+)\.dist-info$/.exec(entry);
      if (match === null || flat(match[1]!) !== flat(name)) continue;
      // Installed from a folder, not from the index.
      const fromFolder = await stat(join(site, entry, "direct_url.json")).then(
        () => true,
        () => false,
      );
      return { version: match[2]!, fromFolder };
    }
  }
  return null;
}

async function checkLocal(
  name: string,
  command: string,
  hint: { git?: string; pypi?: string } | undefined,
): Promise<McpServer> {
  const server: McpServer = {
    name,
    kind: "local",
    installed: null,
    latest: null,
    outdated: false,
    source: null,
    path: null,
    error: null,
  };
  try {
    // A venv's python links out of the folder, so only a link that is the
    // server itself means it comes with an app.
    const inside = relative(ROOT, command).split(sep);
    if (inside[0] === ".." || inside.length < 2) {
      return { ...server, kind: "app", source: command, path: command };
    }
    if (!inside.includes(".venv")) {
      const target = await realpath(command);
      if (relative(await realpath(ROOT), target).startsWith("..")) {
        return { ...server, kind: "app", source: target, path: command };
      }
    }
    const folder = join(ROOT, inside[0]!);
    server.path = folder;
    const isGit = await stat(join(folder, ".git")).then(
      () => true,
      () => false,
    );
    if (isGit) {
      server.installed = await git([
        "-C",
        folder,
        "describe",
        "--tags",
        "--always",
      ]);
      server.source =
        hint?.git ?? (await git(["-C", folder, "remote", "get-url", "origin"]));
      server.latest = await latestTag(server.source);
      const tag = await git([
        "-C",
        folder,
        "describe",
        "--tags",
        "--abbrev=0",
      ]);
      server.outdated = compare(server.latest, tag) > 0;
      return server;
    }
    const found = await venvPackage(folder, basename(command));
    if (found === null) throw new Error("installed version not found");
    server.installed = found.version;
    if (hint?.git !== undefined) {
      server.source = hint.git;
      server.latest = await latestTag(hint.git);
    } else if (hint?.pypi !== undefined || !found.fromFolder) {
      const pypi = hint?.pypi ?? basename(command);
      server.source = `https://pypi.org/project/${pypi}/`;
      server.latest = await latestPypi(pypi);
    } else {
      throw new Error('unknown source: add "updates" to servers.json');
    }
    server.outdated = compare(server.latest, server.installed) > 0;
    return server;
  } catch (error) {
    return {
      ...server,
      error: error instanceof Error ? error.message.slice(0, 300) : "failed",
    };
  }
}

export function createMcpUpdates(bb: BbPluginApi) {
  async function others(local: Set<string>): Promise<McpServer[]> {
    const listed = await bb.sdk.plugins
      .callRpc({
        pluginId: "bb--mcp-gateway",
        method: "connections.list",
        input: null,
        outputSchema: z.object({
          connections: z.array(z.object({ name: z.string(), url: z.string() })),
        }),
      })
      .catch(() => ({ connections: [] }));
    return listed.connections
      .filter((connection) => !local.has(connection.name))
      .map((connection): McpServer => {
        const here = /\/\/(127\.0\.0\.1|localhost)[:/]/.test(connection.url);
        return {
          name: connection.name,
          kind: here ? "app" : "remote",
          installed: null,
          latest: null,
          outdated: false,
          source: connection.url,
          path: null,
          error: null,
        };
      });
  }

  async function check(): Promise<McpUpdates> {
    const config = await readFile(join(ROOT, "servers.json"), "utf8").then(
      (text) => configSchema.parse(JSON.parse(text)),
      () => ({ mcpServers: {} }) as z.infer<typeof configSchema>,
    );
    const entries: [string, z.infer<typeof configSchema>["mcpServers"][string]][] =
      Object.entries(config.mcpServers);
    // The bridge that serves them all is installed the same way.
    const bridge = join(ROOT, "mcp-proxy/.venv/bin/mcp-proxy");
    if (entries.length > 0) entries.push(["mcp-proxy", { command: bridge }]);
    const local = await Promise.all(
      entries.map(([name, server]) =>
        checkLocal(name, server.command, server.updates),
      ),
    );
    const result = {
      checkedAt: Date.now(),
      servers: [
        ...local,
        ...(await others(new Set(local.map((server) => server.name)))),
      ].sort((a, b) => a.name.localeCompare(b.name)),
    };
    await bb.storage.kv.set(KEY, result);
    return result;
  }

  // One check at a time: the card, the page and the CLI can ask together.
  let running: Promise<McpUpdates> | null = null;
  return async function updates(refresh: boolean): Promise<McpUpdates> {
    if (!refresh) {
      const cached = mcpUpdatesSchema.safeParse(await bb.storage.kv.get(KEY));
      if (cached.success && Date.now() - cached.data.checkedAt < MAX_AGE_MS)
        return cached.data;
    }
    running ??= check().finally(() => {
      running = null;
    });
    return running;
  };
}
