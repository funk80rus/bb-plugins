import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Google accounts signed in to the `workspace-mcp` server, which keeps one
 * `<email>.json` per account. Only the names are read, never the files.
 */
export function googleAccounts(
  folder = join(homedir(), ".google_workspace_mcp", "credentials"),
): string[] {
  try {
    return readdirSync(folder)
      .filter((name) => /^[^@\s]+@[^@\s]+\.json$/.test(name))
      .map((name) => name.slice(0, -".json".length))
      .sort();
  } catch {
    // Another server is behind the connection, or nobody signed in yet.
    return [];
  }
}
