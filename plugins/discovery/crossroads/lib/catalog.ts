// The public bb plugin catalog, read from getbb.app: the bb-community
// marketplace (listed plugins, with their GitHub author) and the crawler's
// report (the version of every source, and the repositories it skipped, such
// as ones with the bb-plugin topic but no release tag yet).

export const CATALOG_URL = "https://getbb.app/marketplace/v2/marketplace.json";
export const REPORT_URL = "https://getbb.app/marketplace/index/v1/report.json";
export const MARKETPLACE = "bb-community";

/** listed: in the store. unreleased: has the topic, no vX.Y.Z tag yet.
 * unlisted: the crawler skipped it for another reason (fork, id taken, …).
 * repo: found on GitHub only (new, or a private repository shared with you). */
export type PluginStatus = "listed" | "unreleased" | "unlisted" | "repo";

export interface IndexedPlugin {
  /** github:owner/repo[/subdir] or npm:package, lower-cased. */
  key: string;
  /** GitHub owner of the repository, or null for npm packages without one. */
  owner: string | null;
  /** The catalog's author login (can differ from the owner for org repos). */
  author: string | null;
  authorName: string | null;
  pluginId: string | null;
  entryId: string | null;
  name: string;
  description: string | null;
  icon: string | null;
  iconUrl: string | null;
  overview: string | null;
  screenshots: string[];
  category: string | null;
  version: string | null;
  status: PluginStatus;
  reason: string | null;
  repoUrl: string | null;
  subdir: string | null;
  publishedAt: number | null;
  pushedAt: number | null;
  private: boolean;
}

type Json = Record<string, unknown>;

const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

function time(value: unknown): number | null {
  const text = str(value);
  if (!text) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

/** "https://github.com/Owner/Repo.git" → ["Owner", "Repo"]. */
export function githubRepo(url: string | null): [string, string] | null {
  if (!url) return null;
  const match = /github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[/#?].*)?$/i.exec(url);
  return match ? [match[1]!, match[2]!] : null;
}

export function sourceKey(owner: string, repo: string, subdir: string | null): string {
  const tail = subdir ? `/${subdir.replace(/^\.?\/+|\/+$/g, "")}` : "";
  return `github:${owner}/${repo}${tail}`.toLowerCase();
}

export function repoUrl(owner: string, repo: string, subdir: string | null): string {
  return subdir
    ? `https://github.com/${owner}/${repo}/tree/HEAD/${subdir.replace(/^\.?\/+/, "")}`
    : `https://github.com/${owner}/${repo}`;
}

interface ReportEntry {
  status?: string;
  reason?: string;
  id?: string;
  version?: string;
}

/** Merges the catalog and the crawler report into one map keyed by source. */
export function buildIndex(catalog: unknown, report: unknown): Map<string, IndexedPlugin> {
  const index = new Map<string, IndexedPlugin>();
  const sources = ((report as Json | null)?.sources ?? {}) as Record<string, ReportEntry>;
  const reportByKey = new Map<string, [string, ReportEntry]>();
  for (const [key, entry] of Object.entries(sources)) reportByKey.set(key.toLowerCase(), [key, entry]);

  const plugins = ((catalog as Json | null)?.plugins ?? []) as Json[];
  for (const plugin of plugins) {
    const source = (plugin.source ?? {}) as Json;
    const git = source.git as Json | undefined;
    const npm = source.npm as Json | undefined;
    const author = (plugin.author ?? {}) as Json;
    let key: string;
    let owner: string | null = null;
    let subdir: string | null = null;
    let url: string | null = null;
    if (git) {
      const parsed = githubRepo(str(git.url));
      subdir = str(git.subdir);
      if (parsed) {
        owner = parsed[0];
        key = sourceKey(parsed[0], parsed[1], subdir);
        url = repoUrl(parsed[0], parsed[1], subdir);
      } else {
        key = `git:${str(git.url) ?? plugin.id}`.toLowerCase();
        url = str(git.url);
      }
    } else if (npm && str(npm.package)) {
      key = `npm:${npm.package}`.toLowerCase();
      url = `https://www.npmjs.com/package/${npm.package}`;
    } else continue;
    const icon = plugin.icon;
    const reported = reportByKey.get(key)?.[1];
    index.set(key, {
      key,
      owner,
      author: str(author.github),
      authorName: str(author.name),
      pluginId: str(plugin.id),
      entryId: str(plugin.id),
      name: str(plugin.displayName) ?? String(plugin.id),
      description: str(plugin.description),
      icon: typeof icon === "string" ? icon : null,
      iconUrl: icon && typeof icon === "object" ? str((icon as Json).url) : null,
      overview: str(plugin.overview),
      screenshots: Array.isArray(plugin.screenshots)
        ? plugin.screenshots.filter((shot): shot is string => typeof shot === "string")
        : [],
      category: str(plugin.category),
      version: str(reported?.version),
      status: "listed",
      reason: null,
      repoUrl: url,
      subdir,
      publishedAt: time(plugin.publishedAt),
      pushedAt: null,
      private: false,
    });
  }

  // Sources the crawler saw but did not list: work in progress and the rest.
  for (const [key, [original, entry]] of reportByKey) {
    if (index.has(key) || entry.status === "listed") continue;
    const match = /^github:([^/]+)\/([^/]+)(?:\/(.+))?$/i.exec(original);
    if (!match) continue;
    const [, owner, repo, subdir] = match;
    if (entry.reason === "fork" || entry.reason === "archived") continue;
    index.set(key, {
      key,
      owner: owner!,
      author: null,
      authorName: null,
      pluginId: str(entry.id),
      entryId: null,
      name: str(entry.id) ?? (subdir ? subdir.split("/").pop()! : repo!),
      description: null,
      icon: null,
      iconUrl: null,
      overview: null,
      screenshots: [],
      category: null,
      version: str(entry.version),
      status: entry.reason === "no-release-tag" ? "unreleased" : "unlisted",
      reason: str(entry.reason),
      repoUrl: repoUrl(owner!, repo!, subdir ?? null),
      subdir: subdir ?? null,
      publishedAt: null,
      pushedAt: null,
      private: false,
    });
  }
  return index;
}

export function belongsTo(plugin: IndexedPlugin, login: string): boolean {
  const needle = login.toLowerCase();
  return plugin.owner?.toLowerCase() === needle || plugin.author?.toLowerCase() === needle;
}

/** Authors of listed plugins, most prolific first: the Discover page. */
export function catalogAuthors(index: Map<string, IndexedPlugin>) {
  const authors = new Map<string, { login: string; name: string | null; plugins: number; latest: number }>();
  for (const plugin of index.values()) {
    if (plugin.status !== "listed") continue;
    const login = plugin.author ?? plugin.owner;
    if (!login) continue;
    const id = login.toLowerCase();
    const row = authors.get(id) ?? { login, name: plugin.authorName, plugins: 0, latest: 0 };
    row.plugins += 1;
    row.latest = Math.max(row.latest, plugin.publishedAt ?? 0);
    authors.set(id, row);
  }
  return [...authors.values()].sort((a, b) => b.plugins - a.plugins || b.latest - a.latest);
}

/** Compares dotted versions; a missing one is the oldest. */
export function compareVersions(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const parts = (v: string) => v.replace(/^v/, "").split(/[.+-]/).map((p) => Number.parseInt(p, 10));
  const left = parts(a);
  const right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = Number.isFinite(left[i]) ? left[i]! : 0;
    const y = Number.isFinite(right[i]) ? right[i]! : 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
