// Crossroads backend: people you follow or build with, found by their GitHub
// login, and every bb plugin they make. Plugins stay in each author's own
// GitHub repository; Crossroads only reads the public bb catalog, the
// crawler's report and GitHub, and installs through bb's own pipeline.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  PluginCliError,
  cliCommand,
  defineCli,
  defineRpcContract,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  CATALOG_URL,
  MARKETPLACE,
  REPORT_URL,
  belongsTo,
  buildIndex,
  catalogAuthors,
  compareVersions,
  type IndexedPlugin,
} from "./lib/catalog";
import { Github, GithubError, parseLogin } from "./lib/github";
import { CrossroadsStore, MIGRATIONS, type FeedEvent, type Person } from "./lib/store";

const CHANGED = "crossroads-changed";
const CATALOG_TTL = 15 * 60_000;
const PROFILE_TTL = 24 * 60 * 60_000;
const IMAGE_HOSTS = /^https:\/\/(avatars\.githubusercontent\.com|github\.com|getbb\.app)\//;
const MAX_IMAGE = 3 * 1024 * 1024;

/** Latest sign of life: first store listing or last push to GitHub. */
const activity = (entry: IndexedPlugin) => Math.max(entry.publishedAt ?? 0, entry.pushedAt ?? 0);

// ── DTOs ────────────────────────────────────────────────────────────────

const statusSchema = z.enum(["listed", "unreleased", "unlisted", "repo"]);

const pluginSchema = z.object({
  key: z.string(),
  owner: z.string().nullable(),
  author: z.string().nullable(),
  pluginId: z.string().nullable(),
  entryId: z.string().nullable(),
  name: z.string(),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  iconSrc: z.string().nullable(),
  overview: z.string().nullable(),
  screenshots: z.array(z.string()),
  category: z.string().nullable(),
  version: z.string().nullable(),
  status: statusSchema,
  reason: z.string().nullable(),
  repoUrl: z.string().nullable(),
  publishedAt: z.number().nullable(),
  pushedAt: z.number().nullable(),
  private: z.boolean(),
  starred: z.boolean(),
  installed: z.object({ version: z.string(), enabled: z.boolean() }).nullable(),
  updateAvailable: z.boolean(),
  /** People in your list this plugin belongs to. */
  people: z.array(z.string()),
});
export type PluginDto = z.infer<typeof pluginSchema>;

const personSchema = z.object({
  login: z.string(),
  name: z.string().nullable(),
  bio: z.string().nullable(),
  avatarSrc: z.string(),
  isOrg: z.boolean(),
  plugins: z.number(),
  fresh: z.number(),
  checkedAt: z.number().nullable(),
  error: z.string().nullable(),
});
export type PersonDto = z.infer<typeof personSchema>;

const eventSchema = z.object({
  id: z.number(),
  at: z.number(),
  login: z.string(),
  kind: z.enum(["published", "new", "release", "listed"]),
  version: z.string().nullable(),
  name: z.string(),
  historical: z.boolean(),
  unread: z.boolean(),
  plugin: pluginSchema.nullable(),
});
export type EventDto = z.infer<typeof eventSchema>;

const authorSchema = z.object({
  login: z.string(),
  name: z.string().nullable(),
  avatarSrc: z.string(),
  plugins: z.number(),
  latest: z.number(),
  following: z.boolean(),
});
export type AuthorDto = z.infer<typeof authorSchema>;

const planSchema = z.object({
  key: z.string(),
  kind: z.enum(["catalog", "git"]),
  name: z.string(),
  author: z.string().nullable(),
  source: z.string(),
  release: z.string().nullable(),
  commit: z.string().nullable(),
  compatible: z.boolean(),
  incompatibleReason: z.string().nullable(),
  warning: z.string().nullable(),
});
export type InstallPlan = z.infer<typeof planSchema>;

const jobSchema = z.object({
  id: z.string(),
  state: z.string(),
  error: z.string().nullable(),
});

const key = z.string().min(3).max(400);
const login = z.string().min(1).max(100);

export const rpcContract = defineRpcContract({
  overview: {
    input: z.null(),
    output: z.object({
      people: z.array(personSchema),
      unread: z.number(),
      starred: z.number(),
      refreshing: z.boolean(),
      catalogAt: z.number().nullable(),
      catalogError: z.string().nullable(),
      hasToken: z.boolean(),
    }),
  },
  feed: {
    input: z.object({
      login: login.optional(),
      limit: z.number().int().min(1).max(500).optional(),
    }),
    output: z.object({ events: z.array(eventSchema) }),
  },
  person: {
    input: z.object({ login }),
    output: z.object({ person: personSchema.nullable(), plugins: z.array(pluginSchema) }),
  },
  starred: { input: z.null(), output: z.object({ plugins: z.array(pluginSchema) }) },
  discover: {
    input: z.object({ query: z.string().max(100).optional() }),
    output: z.object({ authors: z.array(authorSchema), total: z.number() }),
  },
  add: {
    input: z.object({ logins: z.array(z.string().max(200)).min(1).max(50) }),
    output: z.object({
      added: z.array(z.string()),
      failed: z.array(z.object({ input: z.string(), error: z.string() })),
    }),
  },
  remove: { input: z.object({ login }), output: z.null() },
  star: { input: z.object({ key }), output: z.null() },
  unstar: { input: z.object({ key }), output: z.null() },
  refresh: { input: z.object({ login: login.optional() }), output: z.null() },
  markSeen: { input: z.null(), output: z.null() },
  installPlan: { input: z.object({ key }), output: planSchema },
  install: {
    input: z.object({ key, commit: z.string().nullable() }),
    output: jobSchema,
  },
  job: { input: z.object({ id: z.string().max(200) }), output: jobSchema },
});

// ── Plugin ──────────────────────────────────────────────────────────────

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    githubToken: {
      type: "string",
      label: "GitHub token (optional)",
      description:
        "Raises GitHub's limit from 60 to 5,000 requests an hour and shows private plugin repositories people shared with you. Read-only access is enough.",
      secret: true,
    },
  });
  const token = async () => {
    const value = (await settings.get()).githubToken;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };

  const db = bb.storage.database();
  bb.storage.migrate(db, MIGRATIONS);
  const store = new CrossroadsStore(db);
  const github = new Github(store, token, (message) => bb.log.info(message));
  const imageDir = join(bb.storage.experimental_directory(), "images");
  mkdirSync(imageDir, { recursive: true });

  const changed = () => bb.realtime.publish(CHANGED, null);

  // ── Catalog ──

  let index = new Map<string, IndexedPlugin>();
  let catalogAt: number | null = null;
  let catalogError: string | null = null;

  async function fetchPublic(url: string, force: boolean): Promise<unknown> {
    const cached = store.cached(url);
    if (cached && !force && Date.now() - cached.fetchedAt < CATALOG_TTL) return JSON.parse(cached.body);
    const headers: Record<string, string> = { "user-agent": "bb-plugin-crossroads" };
    if (cached?.etag) headers["if-none-match"] = cached.etag;
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
      if (response.status === 304 && cached) {
        store.touch(url);
        return JSON.parse(cached.body);
      }
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const body = await response.text();
      const parsed = JSON.parse(body) as unknown;
      store.cache(url, response.headers.get("etag"), body);
      return parsed;
    } catch (cause) {
      if (cached) return JSON.parse(cached.body);
      throw cause;
    }
  }

  async function loadCatalog(force = false) {
    try {
      const [catalog, report] = await Promise.all([
        fetchPublic(CATALOG_URL, force),
        fetchPublic(REPORT_URL, force),
      ]);
      index = buildIndex(catalog, report);
      catalogAt = store.cached(CATALOG_URL)?.fetchedAt ?? Date.now();
      catalogError = null;
    } catch (cause) {
      catalogError = cause instanceof Error ? cause.message : String(cause);
      bb.log.warn(`catalog: ${catalogError}`);
    }
  }

  // ── Installed plugins ──

  let installedCache: { at: number; map: Map<string, { version: string; enabled: boolean }> } | null = null;
  async function installed() {
    if (installedCache && Date.now() - installedCache.at < 5_000) return installedCache.map;
    const map = new Map<string, { version: string; enabled: boolean }>();
    try {
      const { plugins } = await bb.sdk.plugins.list();
      for (const entry of plugins) map.set(entry.id, { version: entry.version, enabled: entry.enabled });
    } catch (cause) {
      bb.log.warn(`plugin list: ${String(cause)}`);
    }
    installedCache = { at: Date.now(), map };
    return map;
  }

  // ── People and their plugins ──

  /** A person's plugins: the catalog's and report's, plus GitHub-only ones. */
  function pluginsOf(person: string): IndexedPlugin[] {
    const found = new Map<string, IndexedPlugin>();
    for (const entry of index.values()) if (belongsTo(entry, person)) found.set(entry.key, entry);
    for (const extra of store.discovered(person)) {
      const known = found.get(extra.key) ?? index.get(extra.key);
      if (!known) found.set(extra.key, extra);
      else if (known.status === "listed")
        found.set(extra.key, { ...known, pushedAt: extra.pushedAt, private: extra.private });
      else
        found.set(extra.key, {
          ...extra,
          status: known.status,
          reason: known.reason,
          version: known.version ?? extra.version,
        });
    }
    return [...found.values()].sort((a, b) => activity(b) - activity(a) || a.name.localeCompare(b.name));
  }

  const imageSrc = (url: string) =>
    `/api/v1/plugins/${bb.pluginId}/http/img?u=${encodeURIComponent(url)}`;
  const avatarSrc = (who: string, url?: string | null) =>
    imageSrc(url ? `${url}${url.includes("?") ? "&" : "?"}s=96` : `https://github.com/${who}.png?size=96`);

  async function toPluginDtos(plugins: IndexedPlugin[]): Promise<PluginDto[]> {
    const local = await installed();
    const starred = new Set(store.stars().map((row) => row.key));
    const people = store.people();
    return plugins.map((entry) => {
      const mine = entry.pluginId ? (local.get(entry.pluginId) ?? null) : null;
      return {
        key: entry.key,
        owner: entry.owner,
        author: entry.author,
        pluginId: entry.pluginId,
        entryId: entry.entryId,
        name: entry.name,
        description: entry.description,
        icon: entry.icon,
        iconSrc: entry.iconUrl ? imageSrc(entry.iconUrl) : null,
        overview: entry.overview,
        screenshots: entry.screenshots.map(imageSrc),
        category: entry.category,
        version: entry.version,
        status: entry.status,
        reason: entry.reason,
        repoUrl: entry.repoUrl,
        publishedAt: entry.publishedAt,
        pushedAt: entry.pushedAt,
        private: entry.private,
        starred: starred.has(entry.key),
        installed: mine,
        updateAvailable:
          mine !== null && entry.status === "listed" && compareVersions(mine.version, entry.version) < 0,
        people: people.filter((person) => belongsTo(entry, person.login)).map((person) => person.login),
      };
    });
  }

  let seen = (await bb.storage.kv.get<number>("seenAt")) ?? Date.now();
  await bb.storage.kv.set("seenAt", seen);

  function toPersonDto(person: Person): PersonDto {
    const fresh = store
      .feed(200, person.login)
      .filter((event) => !event.historical && event.at > seen).length;
    return {
      login: person.login,
      name: person.name,
      bio: person.bio,
      avatarSrc: avatarSrc(person.login, person.avatarUrl),
      isOrg: person.type === "Organization",
      plugins: pluginsOf(person.login).length,
      fresh,
      checkedAt: person.checkedAt,
      error: person.error,
    };
  }

  // ── Refresh ──

  let running: Promise<void> | null = null;
  const queue = new Set<string>();
  let fullQueued = false;

  async function checkPerson(person: Person) {
    const firstCheck = person.checkedAt === null;
    let current = person.login;
    try {
      if (!person.avatarUrl || !person.checkedAt || Date.now() - person.checkedAt > PROFILE_TTL) {
        const profile = await github.profile(person.login);
        if (!profile) throw new GithubError(`GitHub has no user or organization "${person.login}".`, 404);
        store.saveProfile(person.login, profile);
        current = profile.login;
      }
      const repos = await github.pluginRepos(current);
      const extra: IndexedPlugin[] = [];
      for (const repo of repos) {
        const prefix = `github:${repo.full_name}`.toLowerCase();
        const known = [...index.values()].filter(
          (entry) => entry.key === prefix || entry.key.startsWith(`${prefix}/`),
        );
        if (known.length) {
          // Known to the catalog: keep only activity and privacy from GitHub,
          // and read names and descriptions the store does not have yet.
          const unlisted = known.some((entry) => entry.status !== "listed");
          const described = unlisted ? await github.describe(repo) : [];
          for (const entry of known) {
            const fromRepo = described.find((candidate) => candidate.key === entry.key);
            extra.push({
              ...entry,
              ...(entry.status !== "listed" && fromRepo
                ? {
                    name: fromRepo.name,
                    description: fromRepo.description,
                    icon: fromRepo.icon,
                    version: entry.version ?? fromRepo.version,
                    pluginId: entry.pluginId ?? fromRepo.pluginId,
                  }
                : {}),
              // A push to a shared repository says nothing about which of its
              // plugins changed, so only a one-plugin repository's push counts
              // for a listed plugin.
              pushedAt:
                repo.pushed_at && (!entry.subdir || entry.status !== "listed")
                  ? Date.parse(repo.pushed_at)
                  : null,
              private: repo.private,
            });
          }
        } else {
          extra.push(...(await github.describe(repo)));
        }
      }
      store.saveDiscovered(current, extra);
      store.markChecked(current, null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      bb.log.warn(`check ${person.login}: ${message}`);
      store.markChecked(current, message);
      // Without GitHub, the catalog still knows their listed plugins.
    }
    store.track(current, pluginsOf(current), firstCheck);
  }

  function refresh(target?: string): Promise<void> {
    if (target) queue.add(target.toLowerCase());
    else fullQueued = true;
    if (running) return running;
    running = (async () => {
      try {
        while (fullQueued || queue.size) {
          const full = fullQueued;
          const only = new Set(queue);
          fullQueued = false;
          queue.clear();
          await loadCatalog(full);
          changed();
          for (const person of store.people()) {
            if (!full && !only.has(person.login.toLowerCase())) continue;
            await checkPerson(person);
            changed();
          }
        }
      } finally {
        running = null;
        changed();
      }
    })();
    return running;
  }

  await loadCatalog();
  bb.background.schedule("refresh", "*/30 * * * *", () => refresh());

  // ── Lookups ──

  function followedPlugins(): IndexedPlugin[] {
    const found = new Map<string, IndexedPlugin>();
    for (const person of store.people())
      for (const entry of pluginsOf(person.login)) found.set(entry.key, entry);
    return [...found.values()].sort((a, b) => activity(b) - activity(a));
  }

  function findPlugin(ref: string): IndexedPlugin | null {
    const needle = ref
      .trim()
      .toLowerCase()
      .replace(/^https:\/\/github\.com\//, "github:")
      .replace(/\/tree\/head\//, "/");
    const pool = [...followedPlugins(), ...index.values()];
    return (
      pool.find((entry) => entry.key === needle) ??
      pool.find((entry) => entry.key === `github:${needle}`) ??
      pool.find((entry) => entry.pluginId?.toLowerCase() === needle) ??
      pool.find((entry) => entry.entryId?.toLowerCase() === needle) ??
      pool.find((entry) => entry.name.toLowerCase() === needle) ??
      store.stars().find((row) => row.key === needle)?.snapshot ??
      null
    );
  }

  async function feedEvents(limit: number, who?: string): Promise<EventDto[]> {
    const people = new Map(store.people().map((person) => [person.login.toLowerCase(), person]));
    const events = store.feed(limit, who);
    const byKey = new Map<string, IndexedPlugin>();
    for (const event of events) {
      if (byKey.has(event.key)) continue;
      const entry =
        pluginsOf(event.login).find((candidate) => candidate.key === event.key) ?? index.get(event.key);
      if (entry) byKey.set(event.key, entry);
    }
    const dtos = new Map((await toPluginDtos([...byKey.values()])).map((dto) => [dto.key, dto]));
    return events.map((event: FeedEvent) => ({
      id: event.id,
      at: event.at,
      login: people.get(event.login.toLowerCase())?.login ?? event.login,
      kind: event.kind,
      version: event.version,
      name: event.name,
      historical: event.historical,
      unread: !event.historical && event.at > seen,
      plugin: dtos.get(event.key) ?? null,
    }));
  }

  async function addPeople(inputs: string[]) {
    const added: string[] = [];
    const failed: { input: string; error: string }[] = [];
    for (const input of inputs.flatMap((value) => value.split(/[\s,]+/)).filter(Boolean)) {
      const parsed = parseLogin(input);
      if (!parsed) {
        failed.push({ input, error: "Not a GitHub login or profile link." });
        continue;
      }
      let canonical = parsed;
      try {
        const profile = await github.profile(parsed);
        if (!profile) {
          failed.push({ input, error: `GitHub has no user or organization "${parsed}".` });
          continue;
        }
        canonical = profile.login;
        store.addPerson(canonical);
        store.saveProfile(canonical, profile);
      } catch (cause) {
        // GitHub is unreachable or rate-limited: add anyway, check later.
        bb.log.warn(`profile ${parsed}: ${String(cause)}`);
        store.addPerson(canonical);
      }
      added.push(canonical);
    }
    changed();
    for (const person of added) void refresh(person);
    return { added, failed };
  }

  async function plan(ref: string): Promise<InstallPlan> {
    const entry = findPlugin(ref);
    if (!entry) throw new Error(`No plugin "${ref}" in Crossroads or the catalog.`);
    if (entry.status === "listed" && entry.entryId) {
      const result = await bb.sdk.plugins.catalog.installPlan({
        entryId: entry.entryId,
        marketplace: MARKETPLACE,
      });
      if (result.kind === "bundled")
        return {
          key: entry.key,
          kind: "catalog",
          name: result.displayName,
          author: null,
          source: result.source,
          release: null,
          commit: null,
          compatible: result.compatible,
          incompatibleReason: result.incompatibleReason,
          warning: null,
        };
      const source = result.resolvedSource;
      return {
        key: entry.key,
        kind: "catalog",
        name: result.displayName,
        author: result.author.github ?? result.author.name,
        source:
          source.kind === "git"
            ? `${source.url}${source.subdir ? ` (${source.subdir})` : ""}`
            : `npm ${source.package}`,
        release: source.kind === "git" ? (source.resolvedTag ?? null) : (source.resolvedVersion ?? null),
        commit: source.kind === "git" ? (source.resolvedCommit ?? null) : (source.resolvedIntegrity ?? null),
        compatible: result.compatible,
        incompatibleReason: result.incompatibleReason,
        warning: "Community plugins are not reviewed by BB. A plugin runs with full access to bb.",
      };
    }
    const repo = entry.repoUrl ? /github\.com\/([^/]+)\/([^/]+)/.exec(entry.repoUrl) : null;
    if (!repo) throw new Error(`"${entry.name}" has no GitHub source to install from.`);
    return {
      key: entry.key,
      kind: "git",
      name: entry.name,
      author: entry.owner,
      source: `https://github.com/${repo[1]}/${repo[2]}${entry.subdir ? ` (${entry.subdir})` : ""}`,
      release: null,
      commit: null,
      compatible: true,
      incompatibleReason: null,
      warning:
        "Not in the store yet: this installs the repository's current default branch, which nobody released or reviewed. A plugin runs with full access to bb.",
    };
  }

  const toJob = (job: { id: string; state: string; error?: unknown }) => ({
    id: job.id,
    state: job.state,
    error: typeof job.error === "string" ? job.error : null,
  });

  async function install(ref: string, commit: string | null) {
    const entry = findPlugin(ref);
    if (!entry) throw new Error(`No plugin "${ref}" in Crossroads or the catalog.`);
    const local = entry.pluginId ? (await installed()).get(entry.pluginId) : undefined;
    installedCache = null;
    if (local && entry.pluginId) {
      // Already installed: update from its recorded source, keeping settings.
      const result = await bb.sdk.plugins.applyUpdate({ pluginId: entry.pluginId });
      changed();
      bb.log.info(`updated ${entry.pluginId}: ${JSON.stringify(result).slice(0, 300)}`);
      return { id: `update:${entry.pluginId}`, state: "succeeded", error: null };
    }
    if (entry.status === "listed" && entry.entryId) {
      const resolved = await bb.sdk.plugins.catalog.installPlan({
        entryId: entry.entryId,
        marketplace: MARKETPLACE,
      });
      if (!resolved.compatible) throw new Error(resolved.incompatibleReason ?? "Not compatible with this bb.");
      if (resolved.kind === "marketplace") {
        const source = resolved.resolvedSource;
        const now = source.kind === "git" ? (source.resolvedCommit ?? null) : (source.resolvedIntegrity ?? null);
        if (now !== commit)
          throw new Error("The plugin's source changed since you looked. Open the install again to review it.");
      }
      const job = await bb.sdk.plugins.catalog.startInstall({
        entryId: entry.entryId,
        marketplace: MARKETPLACE,
        ...(resolved.kind === "marketplace" ? { confirmedSource: resolved.resolvedSource } : {}),
      });
      return toJob(job);
    }
    const repo = entry.repoUrl ? /github\.com\/([^/]+)\/([^/]+)/.exec(entry.repoUrl) : null;
    if (!repo) throw new Error(`"${entry.name}" has no GitHub source to install from.`);
    const job = await bb.sdk.plugins.startInstall({
      source: `https://github.com/${repo[1]}/${repo[2]}`,
      ...(entry.subdir ? { subdirectory: entry.subdir } : {}),
    });
    return toJob(job);
  }

  // ── Images (avatars, store icons and screenshots), cached on disk ──

  bb.http.route("GET", "/img", async (c) => {
    const url = c.req.query("u") ?? "";
    if (!IMAGE_HOSTS.test(url) || url.length > 600) return new Response("Not found", { status: 404 });
    const file = join(imageDir, createHash("sha256").update(url).digest("hex"));
    const headers = (type: string) => ({
      "content-type": type,
      "cache-control": "private, max-age=86400",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "x-content-type-options": "nosniff",
    });
    try {
      const [type, fetchedAt] = readFileSync(`${file}.meta`, "utf8").split("\n");
      if (Date.now() - Number(fetchedAt ?? 0) < 7 * PROFILE_TTL)
        return new Response(readFileSync(file), { headers: headers(type!) });
    } catch {
      // Not cached yet.
    }
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "bb-plugin-crossroads" },
        signal: AbortSignal.timeout(20_000),
      });
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
      if (!response.ok || !type.startsWith("image/")) return new Response("Not found", { status: 404 });
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_IMAGE) return new Response("Too large", { status: 413 });
      writeFileSync(file, bytes);
      writeFileSync(`${file}.meta`, `${type}\n${Date.now()}`);
      return new Response(bytes, { headers: headers(type) });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  // ── RPC ──

  bb.rpc.register(rpcContract, {
    async overview() {
      return {
        people: store.people().map(toPersonDto),
        unread: store.unread(seen),
        starred: store.stars().length,
        refreshing: running !== null,
        catalogAt,
        catalogError,
        hasToken: (await token()) !== null,
      };
    },
    async feed({ login: who, limit }) {
      return { events: await feedEvents(limit ?? 150, who) };
    },
    async person({ login: who }) {
      const person = store.person(who);
      return {
        person: person ? toPersonDto(person) : null,
        plugins: await toPluginDtos(pluginsOf(person?.login ?? who)),
      };
    },
    async starred() {
      const rows = store.stars();
      return { plugins: await toPluginDtos(rows.map((row) => findPlugin(row.key) ?? row.snapshot)) };
    },
    discover({ query }) {
      const people = new Set(store.people().map((person) => person.login.toLowerCase()));
      const all = catalogAuthors(index);
      const needle = query?.trim().toLowerCase() ?? "";
      const matches = needle
        ? all.filter(
            (author) =>
              author.login.toLowerCase().includes(needle) || author.name?.toLowerCase().includes(needle),
          )
        : all;
      return {
        total: all.length,
        authors: matches.slice(0, 120).map((author) => ({
          ...author,
          avatarSrc: avatarSrc(author.login),
          following: people.has(author.login.toLowerCase()),
        })),
      };
    },
    add: ({ logins }) => addPeople(logins),
    remove({ login: who }) {
      store.removePerson(who);
      changed();
      return null;
    },
    star({ key: ref }) {
      const entry = findPlugin(ref);
      if (!entry) throw new Error("That plugin is no longer in the catalog.");
      store.star(entry);
      changed();
      return null;
    },
    unstar({ key: ref }) {
      store.unstar(ref);
      changed();
      return null;
    },
    refresh({ login: who }) {
      void refresh(who);
      changed();
      return null;
    },
    async markSeen() {
      seen = Date.now();
      await bb.storage.kv.set("seenAt", seen);
      changed();
      return null;
    },
    installPlan: ({ key: ref }) => plan(ref),
    install: ({ key: ref, commit }) => install(ref, commit),
    async job({ id }) {
      if (id.startsWith("update:")) return { id, state: "succeeded", error: null };
      const job = await bb.sdk.plugins.installJobs.get({ jobId: id });
      if (job.state === "succeeded") {
        installedCache = null;
        changed();
      }
      return toJob(job);
    },
  });

  // ── CLI for agents: bb crossroads … ──

  const jsonOption = { type: "boolean", description: "Print JSON" } as const;
  const output = (json: boolean, value: unknown, text: string) => ({
    exitCode: 0,
    stdout: json ? JSON.stringify(value, null, 2) : text,
  });
  const statusLabel: Record<IndexedPlugin["status"], string> = {
    listed: "in store",
    unreleased: "no release yet",
    unlisted: "not listed",
    repo: "GitHub only",
  };
  const pluginLine = (entry: IndexedPlugin) =>
    [
      `${entry.name}${entry.version ? ` v${entry.version}` : ""}  [${statusLabel[entry.status]}${entry.private ? ", private" : ""}]  ${entry.owner ?? entry.author ?? ""}`,
      `    ${entry.description ?? ""}`,
      `    ${entry.status === "listed" && entry.entryId ? `bb plugin install ${entry.entryId}` : (entry.repoUrl ?? "")}`,
    ].join("\n");
  const requirePerson = (who: string) => {
    const person = store.person(who.replace(/^@/, ""));
    if (!person)
      throw new PluginCliError(`"${who}" is not in Crossroads`, {
        code: "not_found",
        hint: "Run `bb crossroads people`, or add them with `bb crossroads add <login>`.",
      });
    return person;
  };
  const requirePlugin = (ref: string) => {
    const entry = findPlugin(ref);
    if (!entry)
      throw new PluginCliError(`No plugin "${ref}"`, {
        code: "not_found",
        hint: "Run `bb crossroads plugins` to see names and ids.",
      });
    return entry;
  };

  bb.cli.register(
    defineCli({
      name: "crossroads",
      summary:
        "Follow the people who make bb plugins: their plugins and a feed of what is new",
      commands: {
        people: cliCommand({
          summary: "The people you follow, with how many plugins each has",
          options: { json: jsonOption },
          async run({ options }) {
            const people = store.people().map(toPersonDto);
            return output(
              options.json,
              people,
              people.length
                ? people
                    .map(
                      (person) =>
                        `${person.login}${person.name ? ` (${person.name})` : ""}  ${person.plugins} plugin(s)${person.error ? `  ! ${person.error}` : ""}`,
                    )
                    .join("\n")
                : "Nobody yet. Follow people with `bb crossroads add <github-login>`.",
            );
          },
        }),
        add: cliCommand({
          summary: "Follow people by GitHub login or profile link",
          positionals: [
            { name: "logins", description: "GitHub logins or links", required: true, variadic: true },
          ],
          options: { json: jsonOption },
          async run({ positionals, options }) {
            const result = await addPeople(positionals.logins);
            const text = [
              result.added.length
                ? `Following: ${result.added.join(", ")} (their plugins load in the background)`
                : null,
              ...result.failed.map((row) => `Not added ${row.input}: ${row.error}`),
            ]
              .filter(Boolean)
              .join("\n");
            return { ...output(options.json, result, text), exitCode: result.added.length ? 0 : 1 };
          },
        }),
        remove: cliCommand({
          summary: "Unfollow a person (their feed goes too)",
          positionals: [{ name: "login", description: "GitHub login", required: true }],
          async run({ positionals }) {
            const person = requirePerson(positionals.login);
            store.removePerson(person.login);
            changed();
            return { exitCode: 0, stdout: `Removed ${person.login}.` };
          },
        }),
        plugins: cliCommand({
          summary: "Plugins of one person, or of everyone you follow",
          positionals: [{ name: "login", description: "GitHub login (optional)" }],
          options: { json: jsonOption },
          async run({ positionals, options }) {
            const entries = positionals.login
              ? pluginsOf(requirePerson(positionals.login).login)
              : followedPlugins();
            return output(
              options.json,
              await toPluginDtos(entries),
              entries.length ? entries.map(pluginLine).join("\n") : "No plugins found yet.",
            );
          },
        }),
        show: cliCommand({
          summary: "One plugin: status, source, overview and how to install it",
          positionals: [
            { name: "plugin", description: "Plugin id, name, or owner/repo", required: true },
          ],
          options: { json: jsonOption },
          async run({ positionals, options }) {
            const entry = requirePlugin(positionals.plugin);
            const [dto] = await toPluginDtos([entry]);
            return output(
              options.json,
              dto,
              [pluginLine(entry), entry.overview ? `\n${entry.overview.slice(0, 4000)}` : null]
                .filter(Boolean)
                .join("\n"),
            );
          },
        }),
        feed: cliCommand({
          summary: "Recent plugins and releases from the people you follow, newest first",
          options: {
            limit: { type: "string", description: "How many events (default 30)" },
            json: jsonOption,
          },
          async run({ options }) {
            const limit = Math.min(Math.max(Number.parseInt(options.limit ?? "30", 10) || 30, 1), 300);
            const events = await feedEvents(limit);
            const verb = {
              published: "published",
              new: "added",
              release: "released",
              listed: "got into the store:",
            };
            return output(
              options.json,
              events,
              events.length
                ? events
                    .map(
                      (event) =>
                        `${new Date(event.at).toISOString().slice(0, 10)}  ${event.login} ${verb[event.kind]} ${event.name}${event.version ? ` v${event.version}` : ""}${event.unread ? "  (new)" : ""}`,
                    )
                    .join("\n")
                : "The feed is empty.",
            );
          },
        }),
        star: cliCommand({
          summary: "Star a plugin",
          positionals: [
            { name: "plugin", description: "Plugin id, name, or owner/repo", required: true },
          ],
          async run({ positionals }) {
            const entry = requirePlugin(positionals.plugin);
            store.star(entry);
            changed();
            return { exitCode: 0, stdout: `Starred ${entry.name}.` };
          },
        }),
        unstar: cliCommand({
          summary: "Remove a star",
          positionals: [
            { name: "plugin", description: "Plugin id, name, or owner/repo", required: true },
          ],
          async run({ positionals }) {
            const entry = findPlugin(positionals.plugin);
            store.unstar(entry?.key ?? positionals.plugin);
            changed();
            return { exitCode: 0, stdout: `Unstarred ${entry?.name ?? positionals.plugin}.` };
          },
        }),
        starred: cliCommand({
          summary: "Your starred plugins",
          options: { json: jsonOption },
          async run({ options }) {
            const entries = store.stars().map((row) => findPlugin(row.key) ?? row.snapshot);
            return output(
              options.json,
              await toPluginDtos(entries),
              entries.length ? entries.map(pluginLine).join("\n") : "No starred plugins.",
            );
          },
        }),
        refresh: cliCommand({
          summary: "Re-read the catalog and everyone's GitHub now",
          async run() {
            await refresh();
            return { exitCode: 0, stdout: `Checked ${store.people().length} people.` };
          },
        }),
      },
    }),
  );
}
