import type { useSdk } from "@get-bb/plugin-sdk/app";

type Sdk = ReturnType<typeof useSdk>;
export type Skill = Awaited<
  ReturnType<Sdk["skills"]["list"]>
>["skills"][number] & { projectId: string };

/** Every skill agents can use on this bb, outside a project folder. */
export async function loadAllSkills(sdk: Sdk): Promise<Skill[]> {
  const projects = await sdk.projects.list({ includePersonal: true });
  const personal = projects.find((project) => project.kind === "personal");
  if (personal === undefined) throw new Error("Personal project not found");
  const { skills } = await sdk.skills.list({
    projectId: personal.id,
    environmentId: null,
  });
  return skills.map((skill) => ({ ...skill, projectId: personal.id }));
}
