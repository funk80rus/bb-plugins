// Small GitHub client: a person's profile and their repositories with the
// bb-plugin topic, including private ones shared with you when a token is set.
// Every response is cached with its ETag, so repeated checks of an unchanged
// account answer 304 and cost almost nothing against GitHub's rate limit.
import {
  repoUrl,
  sourceKey,
  type IndexedPlugin,
} from "./catalog";
import type { CrossroadsStore } from "./store";

export class GithubError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly rateLimited = false,
  ) {
    super(message);
    this.name = "GithubError";
  }
}

export interface Profile {
  login: string;
  name: string | null;
  bio: string | null;
  avatarUrl: string | null;
  type: string | null;
}

interface Repo {
  name: string;
  full_name: string;
  owner: { login: string };
  description: string | null;
  topics?: string[];
  private: boolean;
  fork: boolean;
  archived: boolean;
  pushed_at: string | null;
  default_branch: string;
}

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

/** Accepts "alice", "@alice" or a github.com URL. */
export function parseLogin(input: string): string | null {
  const text = input.trim().replace(/^@/, "");
  const fromUrl = /github\.com\/([^/\s?#]+)/i.exec(text)?.[1];
  const login = fromUrl ?? text;
  return LOGIN.test(login) ? login : null;
}

export class Github {
  constructor(
    private readonly store: CrossroadsStore,
    private readonly token: () => Promise<string | null>,
    private readonly log: (message: string) => void,
  ) {}

  /** GET with ETag caching. Returns null for 404. */
  async get<T>(path: string, accept = "application/vnd.github+json"): Promise<T | null> {
    const url = path.startsWith("http") ? path : `https://api.github.com${path}`;
    const token = await this.token();
    // A token changes what GitHub returns (private repos), so cache per mode.
    const cacheKey = `${token ? "auth" : "anon"} ${accept} ${url}`;
    const cached = this.store.cached(cacheKey);
    const headers: Record<string, string> = {
      accept,
      "user-agent": "bb-plugin-crossroads",
      "x-github-api-version": "2022-11-28",
    };
    if (token) headers.authorization = `Bearer ${token}`;
    if (cached?.etag) headers["if-none-match"] = cached.etag;
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (response.status === 304 && cached) {
      this.store.touch(cacheKey);
      return JSON.parse(cached.body) as T;
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      const remaining = response.headers.get("x-ratelimit-remaining");
      const limited = (response.status === 403 || response.status === 429) && remaining === "0";
      if (limited && cached) {
        this.log(`GitHub rate limit reached; using the cached ${url}`);
        return JSON.parse(cached.body) as T;
      }
      throw new GithubError(
        limited
          ? token
            ? "GitHub rate limit reached; try again later."
            : "GitHub rate limit reached (60 requests an hour without a token). Add a GitHub token in the plugin settings."
          : response.status === 401
            ? "GitHub rejected the token in the plugin settings."
            : `GitHub answered ${response.status} for ${url}`,
        response.status,
        limited,
      );
    }
    const body = accept.includes("raw") ? JSON.stringify(await response.text()) : await response.text();
    this.store.cache(cacheKey, response.headers.get("etag"), body);
    return JSON.parse(body) as T;
  }

  async profile(login: string): Promise<Profile | null> {
    const user = await this.get<{
      login: string;
      name: string | null;
      bio: string | null;
      avatar_url: string | null;
      type: string | null;
    }>(`/users/${encodeURIComponent(login)}`);
    if (!user) return null;
    return {
      login: user.login,
      name: user.name,
      bio: user.bio,
      avatarUrl: user.avatar_url,
      type: user.type,
    };
  }

  /** The person's repositories carrying the bb-plugin topic. */
  async pluginRepos(login: string): Promise<Repo[]> {
    const repos = new Map<string, Repo>();
    for (let page = 1; page <= 3; page++) {
      const batch =
        (await this.get<Repo[]>(
          `/users/${encodeURIComponent(login)}/repos?per_page=100&sort=pushed&type=owner&page=${page}`,
        )) ?? [];
      for (const repo of batch) repos.set(repo.full_name.toLowerCase(), repo);
      if (batch.length < 100) break;
    }
    if (await this.token()) {
      // Private repositories shared with you, owned by this person or org.
      const mine =
        (await this.get<Repo[]>(
          "/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member",
        )) ?? [];
      for (const repo of mine)
        if (repo.owner.login.toLowerCase() === login.toLowerCase())
          repos.set(repo.full_name.toLowerCase(), repo);
    }
    return [...repos.values()].filter(
      (repo) => !repo.fork && !repo.archived && (repo.topics ?? []).includes("bb-plugin"),
    );
  }

  private async packageJson(owner: string, repo: string, dir: string | null) {
    const path = `${dir ? `${dir.replace(/^\.?\/+|\/+$/g, "")}/` : ""}package.json`;
    const text = await this.get<string>(
      `/repos/${owner}/${repo}/contents/${path}`,
      "application/vnd.github.raw+json",
    );
    if (!text) return null;
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  /**
   * Reads a repository the catalog does not know yet: its root package.json,
   * or each plugin its .bb/plugins.json collection lists.
   */
  async describe(repo: Repo): Promise<IndexedPlugin[]> {
    const owner = repo.owner.login;
    const plugins: IndexedPlugin[] = [];
    const make = (pkg: Record<string, unknown> | null, subdir: string | null): IndexedPlugin => {
      const bb = (pkg?.bb ?? {}) as Record<string, unknown>;
      const branding = (bb.branding ?? {}) as Record<string, unknown>;
      const icon = typeof branding.icon === "string" && !branding.icon.includes("/") ? branding.icon : null;
      const name = typeof pkg?.name === "string" ? pkg.name : repo.name;
      return {
        key: sourceKey(owner, repo.name, subdir),
        owner,
        author: owner,
        authorName: null,
        pluginId: name.replace(/^@[^/]+\//, "").replace(/^bb-plugin-/, ""),
        entryId: null,
        name: typeof bb.name === "string" ? bb.name : (subdir?.split("/").pop() ?? repo.name),
        description:
          typeof bb.description === "string" ? bb.description : repo.description,
        icon,
        iconUrl: null,
        overview: null,
        screenshots: [],
        category: null,
        version: typeof pkg?.version === "string" ? pkg.version : null,
        status: "repo",
        reason: null,
        repoUrl: repoUrl(owner, repo.name, subdir),
        subdir,
        publishedAt: null,
        pushedAt: repo.pushed_at ? Date.parse(repo.pushed_at) : null,
        private: repo.private,
      };
    };
    const root = await this.packageJson(owner, repo.name, null);
    if (root?.bb) return [make(root, null)];
    const collection = await this.get<string>(
      `/repos/${owner}/${repo.name}/contents/.bb/plugins.json`,
      "application/vnd.github.raw+json",
    );
    if (collection) {
      try {
        const parsed = JSON.parse(collection) as { plugins?: { source?: string }[] };
        for (const entry of (parsed.plugins ?? []).slice(0, 30)) {
          if (typeof entry.source !== "string") continue;
          const dir = entry.source.replace(/^\.\//, "").replace(/\/+$/, "");
          plugins.push(make(await this.packageJson(owner, repo.name, dir), dir));
        }
      } catch {
        // An unreadable collection: show the repository itself below.
      }
    }
    return plugins.length ? plugins : [make(root, null)];
  }
}
