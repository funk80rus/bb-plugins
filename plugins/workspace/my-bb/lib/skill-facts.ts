// What bb's own skill list does not say: which skills wait for the user's call,
// how long their instructions are, and where they came from.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { readFrontmatter } from "./skill-files";
import type { SkillStore } from "./skill-store";
import { folders, listBbSkills, type SkillSwitch } from "./skill-switch";
import { countTokens } from "./tokens";

export const skillFactsSchema = z.object({
  filePath: z.string(),
  manualOnly: z.boolean(),
  /** The whole SKILL.md, which an agent reads when it uses the skill. */
  fileTokens: z.number(),
  github: z
    .object({ repo: z.string(), path: z.string(), updateAvailable: z.boolean() })
    .nullable(),
});
export type SkillFacts = z.infer<typeof skillFactsSchema>;

export async function listSkillFacts(
  bb: BbPluginApi,
  skills: SkillSwitch,
  store: SkillStore,
): Promise<SkillFacts[]> {
  const [on, off, sources] = await Promise.all([
    listBbSkills(bb),
    skills.list(),
    store.sources.read(),
  ]);
  const files = [
    ...on.map(({ filePath }) => ({ filePath, file: filePath })),
    ...off.map(({ filePath }) => ({
      filePath,
      file: join(folders(filePath).off, "SKILL.md"),
    })),
  ];
  return Promise.all(
    files.map(async ({ filePath, file }) => {
      const text = await readFile(file, "utf8").catch(() => "");
      const source = sources[filePath];
      return {
        filePath,
        manualOnly: readFrontmatter(text).manualOnly,
        fileTokens: countTokens(text),
        github:
          source === undefined
            ? null
            : {
                repo: source.repo,
                path: source.path,
                updateAvailable: source.tree !== source.latestTree,
              },
      };
    }),
  );
}
