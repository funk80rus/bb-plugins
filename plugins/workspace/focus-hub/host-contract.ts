import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

/**
 * - `current`: nothing new on the server
 * - `behind`: new commits, and nothing of the user's is in the way
 * - `untracked`: new commits; the user has new files next to the code, which
 *   git never overwrites, so an update needs only a confirmation
 * - `modified`: the user has uncommitted edits
 * - `own-commits`: the user has commits the server does not
 * - `diverged`: the checkout is on another line of history
 * - `unknown`: the server branch was never fetched
 */
export const subprojectStateSchema = z.enum([
  "current",
  "behind",
  "untracked",
  "modified",
  "own-commits",
  "diverged",
  "unknown",
]);
export type SubprojectState = z.infer<typeof subprojectStateSchema>;

export const subprojectSchema = z.object({
  /** Relative to the project folder. */
  path: z.string(),
  name: z.string(),
  /** Page of the repository, without credentials; null for an unusual address. */
  webUrl: z.string().nullable(),
  compareUrl: z.string().nullable(),
  /** Null when the checkout is pinned to a commit. */
  branch: z.string().nullable(),
  head: z.string(),
  targetBranch: z.string().nullable(),
  behind: z.number(),
  ownCommits: z.number(),
  modifiedFiles: z.number(),
  untrackedFiles: z.number(),
  /** Repositories inside this one; they move together with it. */
  nested: z.array(z.string()),
  /** A start command found from the repository's own files, if it can be run. */
  startCommand: z.string().nullable(),
  state: subprojectStateSchema,
  /** When the server was last asked, as the repository itself remembers it. */
  checkedAt: z.number().nullable(),
  error: z.string().nullable(),
});
export type Subproject = z.infer<typeof subprojectSchema>;

export const subprojectScanSchema = z.object({
  subprojects: z.array(subprojectSchema),
  /** The project is too large; some folders were not looked into. */
  truncated: z.boolean(),
});
export type SubprojectScan = z.infer<typeof subprojectScanSchema>;

export const hostContract = defineRpcContract({
  scan: {
    input: z.object({ root: z.string().min(1), fetch: z.boolean() }).strict(),
    output: subprojectScanSchema,
  },
  update: {
    input: z
      .object({
        root: z.string().min(1),
        path: z.string().min(1),
        allowUntracked: z.boolean(),
      })
      .strict(),
    output: subprojectSchema,
  },
  bootedAt: {
    input: z.null(),
    output: z.object({ bootedAt: z.number() }),
  },
});
