// Crossroads storage: the people you added, the plugins they had at the last
// check (to tell what is new), the feed built from those changes, your
// starred plugins, and a cache of GitHub/getbb.app responses.
import type Database from "better-sqlite3";
import type { IndexedPlugin } from "./catalog";

// people.kind is a leftover column: everyone in the list is simply followed.
// Migrations are compared verbatim, so never edit the statements below.
export const MIGRATIONS = [
  `CREATE TABLE people (
     login TEXT PRIMARY KEY COLLATE NOCASE,
     name TEXT, bio TEXT, avatar_url TEXT, type TEXT,
     kind TEXT NOT NULL DEFAULT 'follow',
     added_at INTEGER NOT NULL,
     checked_at INTEGER,
     error TEXT
   )`,
  `CREATE TABLE tracked (
     login TEXT NOT NULL COLLATE NOCASE,
     key TEXT NOT NULL,
     version TEXT, status TEXT NOT NULL,
     first_seen INTEGER NOT NULL,
     PRIMARY KEY (login, key)
   )`,
  `CREATE TABLE discovered (
     login TEXT NOT NULL COLLATE NOCASE,
     key TEXT NOT NULL,
     data TEXT NOT NULL,
     PRIMARY KEY (login, key)
   )`,
  `CREATE TABLE stars (key TEXT PRIMARY KEY, added_at INTEGER NOT NULL, data TEXT NOT NULL)`,
  `CREATE TABLE events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     at INTEGER NOT NULL,
     login TEXT NOT NULL COLLATE NOCASE,
     key TEXT NOT NULL,
     kind TEXT NOT NULL,
     version TEXT,
     name TEXT NOT NULL,
     historical INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE INDEX events_at ON events(at DESC)`,
  `CREATE TABLE http_cache (url TEXT PRIMARY KEY, etag TEXT, body TEXT NOT NULL, fetched_at INTEGER NOT NULL)`,
];

/** published: seen when the person was added (its listing date).
 * new: a plugin that appeared later. release: a new version.
 * listed: a work-in-progress plugin reached the store. */
export type EventKind = "published" | "new" | "release" | "listed";

export interface Person {
  login: string;
  name: string | null;
  bio: string | null;
  avatarUrl: string | null;
  type: string | null;
  addedAt: number;
  checkedAt: number | null;
  error: string | null;
}

export interface FeedEvent {
  id: number;
  at: number;
  login: string;
  key: string;
  kind: EventKind;
  version: string | null;
  name: string;
  historical: boolean;
}

interface PersonRow {
  login: string;
  name: string | null;
  bio: string | null;
  avatar_url: string | null;
  type: string | null;
  added_at: number;
  checked_at: number | null;
  error: string | null;
}

const toPerson = (row: PersonRow): Person => ({
  login: row.login,
  name: row.name,
  bio: row.bio,
  avatarUrl: row.avatar_url,
  type: row.type,
  addedAt: row.added_at,
  checkedAt: row.checked_at,
  error: row.error,
});

export class CrossroadsStore {
  constructor(private readonly db: Database.Database) {}

  people(): Person[] {
    return (
      this.db.prepare("SELECT * FROM people ORDER BY login COLLATE NOCASE").all() as PersonRow[]
    ).map(toPerson);
  }

  person(login: string): Person | null {
    const row = this.db.prepare("SELECT * FROM people WHERE login = ?").get(login) as PersonRow | undefined;
    return row ? toPerson(row) : null;
  }

  addPerson(login: string): { added: boolean } {
    if (this.person(login)) return { added: false };
    this.db.prepare("INSERT INTO people (login, added_at) VALUES (?, ?)").run(login, Date.now());
    return { added: true };
  }

  removePerson(login: string): boolean {
    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM tracked WHERE login = ?").run(login);
      this.db.prepare("DELETE FROM discovered WHERE login = ?").run(login);
      this.db.prepare("DELETE FROM events WHERE login = ?").run(login);
      return this.db.prepare("DELETE FROM people WHERE login = ?").run(login).changes > 0;
    });
    return tx();
  }

  saveProfile(
    login: string,
    profile: { login: string; name: string | null; bio: string | null; avatarUrl: string | null; type: string | null },
  ) {
    this.db
      .prepare(
        "UPDATE people SET login = ?, name = ?, bio = ?, avatar_url = ?, type = ? WHERE login = ?",
      )
      .run(profile.login, profile.name, profile.bio, profile.avatarUrl, profile.type, login);
  }

  markChecked(login: string, error: string | null) {
    this.db
      .prepare("UPDATE people SET checked_at = ?, error = ? WHERE login = ?")
      .run(Date.now(), error, login);
  }

  discovered(login: string): IndexedPlugin[] {
    return (
      this.db.prepare("SELECT data FROM discovered WHERE login = ?").all(login) as { data: string }[]
    ).map((row) => JSON.parse(row.data) as IndexedPlugin);
  }

  saveDiscovered(login: string, plugins: IndexedPlugin[]) {
    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM discovered WHERE login = ?").run(login);
      const insert = this.db.prepare("INSERT OR REPLACE INTO discovered (login, key, data) VALUES (?, ?, ?)");
      for (const plugin of plugins) insert.run(login, plugin.key, JSON.stringify(plugin));
    });
    tx();
  }

  /**
   * Records what a person has now and returns the feed events for what
   * changed. On the first check every plugin becomes a "published" event at
   * its listing date, so the feed starts with their history.
   */
  track(login: string, plugins: IndexedPlugin[], firstCheck: boolean): number {
    const now = Date.now();
    const previous = new Map(
      (
        this.db.prepare("SELECT key, version, status FROM tracked WHERE login = ?").all(login) as {
          key: string;
          version: string | null;
          status: string;
        }[]
      ).map((row) => [row.key, row]),
    );
    let fresh = 0;
    const tx = this.db.transaction(() => {
      const event = this.db.prepare(
        "INSERT INTO events (at, login, key, kind, version, name, historical) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      const upsert = this.db.prepare(
        `INSERT INTO tracked (login, key, version, status, first_seen) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (login, key) DO UPDATE SET version = excluded.version, status = excluded.status`,
      );
      const seen = new Set<string>();
      for (const plugin of plugins) {
        seen.add(plugin.key);
        const before = previous.get(plugin.key);
        if (firstCheck) {
          const at = plugin.publishedAt ?? plugin.pushedAt;
          if (at) event.run(at, login, plugin.key, "published", plugin.version, plugin.name, 1);
        } else if (!before) {
          event.run(now, login, plugin.key, "new", plugin.version, plugin.name, 0);
          fresh++;
        } else if (before.status !== "listed" && plugin.status === "listed") {
          event.run(now, login, plugin.key, "listed", plugin.version, plugin.name, 0);
          fresh++;
        } else if (plugin.version && before.version && plugin.version !== before.version) {
          event.run(now, login, plugin.key, "release", plugin.version, plugin.name, 0);
          fresh++;
        }
        upsert.run(login, plugin.key, plugin.version, plugin.status, before ? now : now);
      }
      // A plugin that vanished from a check (rate limit, deleted repo) stays
      // tracked only while the person's list still mentions it.
      const drop = this.db.prepare("DELETE FROM tracked WHERE login = ? AND key = ?");
      for (const key of previous.keys()) if (!seen.has(key)) drop.run(login, key);
    });
    tx();
    return fresh;
  }

  feed(limit: number, login?: string): FeedEvent[] {
    const rows = (
      login
        ? this.db.prepare("SELECT * FROM events WHERE login = ? ORDER BY at DESC, id DESC LIMIT ?").all(login, limit)
        : this.db.prepare("SELECT * FROM events ORDER BY at DESC, id DESC LIMIT ?").all(limit)
    ) as {
      id: number;
      at: number;
      login: string;
      key: string;
      kind: EventKind;
      version: string | null;
      name: string;
      historical: number;
    }[];
    return rows.map((row) => ({ ...row, historical: row.historical === 1 }));
  }

  unread(since: number): number {
    return (
      this.db.prepare("SELECT COUNT(*) AS n FROM events WHERE historical = 0 AND at > ?").get(since) as { n: number }
    ).n;
  }

  stars(): { key: string; addedAt: number; snapshot: IndexedPlugin }[] {
    return (
      this.db.prepare("SELECT * FROM stars ORDER BY added_at DESC").all() as {
        key: string;
        added_at: number;
        data: string;
      }[]
    ).map((row) => ({ key: row.key, addedAt: row.added_at, snapshot: JSON.parse(row.data) as IndexedPlugin }));
  }

  star(plugin: IndexedPlugin) {
    this.db
      .prepare("INSERT OR REPLACE INTO stars (key, added_at, data) VALUES (?, COALESCE((SELECT added_at FROM stars WHERE key = ?), ?), ?)")
      .run(plugin.key, plugin.key, Date.now(), JSON.stringify(plugin));
  }

  unstar(key: string): boolean {
    return this.db.prepare("DELETE FROM stars WHERE key = ?").run(key).changes > 0;
  }

  cached(url: string): { etag: string | null; body: string; fetchedAt: number } | null {
    const row = this.db.prepare("SELECT etag, body, fetched_at FROM http_cache WHERE url = ?").get(url) as
      | { etag: string | null; body: string; fetched_at: number }
      | undefined;
    return row ? { etag: row.etag, body: row.body, fetchedAt: row.fetched_at } : null;
  }

  cache(url: string, etag: string | null, body: string) {
    this.db
      .prepare("INSERT OR REPLACE INTO http_cache (url, etag, body, fetched_at) VALUES (?, ?, ?, ?)")
      .run(url, etag, body, Date.now());
  }

  touch(url: string) {
    this.db.prepare("UPDATE http_cache SET fetched_at = ? WHERE url = ?").run(Date.now(), url);
  }
}
