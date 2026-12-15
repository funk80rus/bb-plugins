// Switches a skill off by moving its folder from "skills" to "skills-disabled"
// next to it, so no agent finds it, inside bb or outside. The files stay whole.
import { mkdir, readFile, realpath, rename } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { canSwitchSkill } from "./setup";
import { exists, readFrontmatter } from "./skill-files";

export const disabledSkillSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  /** Where SKILL.md is when the skill is on. */
  filePath: z.string(),
  /** Switched off with its whole group, so the group's switch brings it back. */
  withGroup: z.boolean().optional(),
});
export type DisabledSkill = z.infer<typeof disabledSkillSchema>;

/** One of the user's skills that My BB may change. */
export interface OwnSkill extends DisabledSkill {
  on: boolean;
  /** Where the folder, or the link to it, is now. */
  place: string;
  /** Where the files really are. */
  folder: string;
}

export function folders(filePath: string) {
  const on = dirname(filePath);
  return {
    on,
    off: join(dirname(dirname(on)), "skills-disabled", basename(on)),
  };
}

export async function listBbSkills(bb: BbPluginApi) {
  const projects = await bb.sdk.projects.list({ includePersonal: true });
  const personal = projects.find((project) => project.kind === "personal");
  if (personal === undefined) throw new Error("Personal project not found");
  return (
    await bb.sdk.skills.list({ projectId: personal.id, environmentId: null })
  ).skills;
}

export function createSkillSwitch(bb: BbPluginApi) {
  const read = async () =>
    (await bb.storage.kv.get<DisabledSkill[]>("disabledSkills")) ?? [];
  const write = (skills: DisabledSkill[]) =>
    bb.storage.kv.set("disabledSkills", skills);

  /** Skips a skill whose folder the user moved back or deleted by hand. */
  async function list(): Promise<DisabledSkill[]> {
    const skills = await Promise.all(
      (await read()).map(async (skill) => {
        const { off } = folders(skill.filePath);
        if (!(await exists(off))) return null;
        // The file may have been edited while the skill is off.
        const text = await readFile(join(off, "SKILL.md"), "utf8").catch(
          () => "",
        );
        const { name, description } = readFrontmatter(text);
        return {
          name: name || skill.name,
          description: description || skill.description,
          filePath: skill.filePath,
        };
      }),
    );
    return skills.filter((skill) => skill !== null);
  }

  /** Only skills bb or My BB lists: the path comes from the page. */
  async function find(
    filePath: string,
    bbSkills?: Awaited<ReturnType<typeof listBbSkills>>,
  ): Promise<OwnSkill> {
    const off = (await list()).find((skill) => skill.filePath === filePath);
    const on =
      off === undefined
        ? (bbSkills ?? (await listBbSkills(bb))).find(
            (skill) => skill.filePath === filePath,
          )
        : undefined;
    if (off === undefined && (on === undefined || !canSwitchSkill(on))) {
      throw new Error("This skill can't be changed here. Reload the page.");
    }
    const { name, description } = (off ?? on)!;
    const place = folders(filePath)[off === undefined ? "on" : "off"];
    return {
      name,
      description,
      filePath,
      on: off === undefined,
      place,
      folder: await realpath(place),
    };
  }

  async function set(filePath: string, on: boolean): Promise<void> {
    await move(await find(filePath), on);
  }

  /**
   * Off keeps in mind which skills were on; on brings back those, or the whole
   * group when none were.
   */
  async function setGroup(filePaths: string[], on: boolean): Promise<void> {
    const bbSkills = await listBbSkills(bb);
    const marked = new Set(
      (await read())
        .filter((item) => item.withGroup && filePaths.includes(item.filePath))
        .map((item) => item.filePath),
    );
    const problems: string[] = [];
    for (const filePath of filePaths) {
      if (on && marked.size > 0 && !marked.has(filePath)) continue;
      try {
        await move(await find(filePath, bbSkills), on, true);
      } catch (cause) {
        problems.push(cause instanceof Error ? cause.message : String(cause));
      }
    }
    if (problems.length > 0) {
      throw new Error(
        `${problems.length} of ${filePaths.length} skills did not change. ${problems[0]}`,
      );
    }
  }

  async function move(
    skill: OwnSkill,
    on: boolean,
    withGroup = false,
  ): Promise<void> {
    const { filePath } = skill;
    if (skill.on === on) return;
    const target = folders(filePath)[on ? "on" : "off"];
    // rename would replace an empty folder without asking.
    if (await exists(target)) {
      throw new Error(`There is already a skill at ${target}.`);
    }
    await mkdir(dirname(target), { recursive: true });
    await rename(skill.place, target);
    if (on) await forget(filePath);
    else await remember({ ...skill, withGroup });
  }

  /** Keeps a skill that is in "skills-disabled" in the list. */
  async function remember(skill: DisabledSkill) {
    const { name, description, filePath, withGroup = false } = skill;
    await write([
      ...(await read()).filter((item) => item.filePath !== filePath),
      { name, description, filePath, withGroup },
    ]);
  }

  async function forget(filePath: string) {
    await write((await read()).filter((item) => item.filePath !== filePath));
  }

  return { list, find, set, setGroup, remember, forget };
}
export type SkillSwitch = ReturnType<typeof createSkillSwitch>;
