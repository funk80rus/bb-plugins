// Which GitHub folder each skill came from.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const skillSourceSchema = z.object({
  /** owner/name */
  repo: z.string(),
  /** Branch, tag or commit; HEAD follows the default branch. */
  ref: z.string(),
  /** The skill's folder in the repository; empty for the whole repository. */
  path: z.string(),
  /** Git's hash of that folder as installed. */
  tree: z.string(),
  /** The same, as last seen on GitHub. */
  latestTree: z.string(),
  /** Our hash of the installed files; another one now means local edits. */
  files: z.string(),
});
export type SkillSource = z.infer<typeof skillSourceSchema>;

export function createSkillSources(bb: BbPluginApi) {
  const read = async () =>
    (await bb.storage.kv.get<Record<string, SkillSource>>("skillSources")) ??
    {};
  return {
    read,
    /** null forgets the source. */
    async set(filePath: string, source: SkillSource | null): Promise<void> {
      const { [filePath]: _previous, ...rest } = await read();
      await bb.storage.kv.set(
        "skillSources",
        source === null ? rest : { ...rest, [filePath]: source },
      );
    },
  };
}
