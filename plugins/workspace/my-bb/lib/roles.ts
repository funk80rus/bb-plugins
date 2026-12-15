// Agent roles belong to the Agent Roles plugin. My BB shows and edits them
// through that plugin's RPC, and keeps the @ mention that gives a thread a role.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const PLUGIN_ID = "agent-roles";
export const MENTION_PROVIDER = "agents";

export const roleSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  providerId: z.string().nullable(),
  model: z.string().nullable(),
  reasoningLevel: z.string().nullable(),
  permissionMode: z.string().nullable(),
  color: z.string(),
});
export type Role = z.infer<typeof roleSchema>;

export const teamSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  nodes: z.array(
    z.object({
      id: z.string(),
      roleSlug: z.string(),
      inputs: z.array(z.string()),
    }),
  ),
});
export type Team = z.infer<typeof teamSchema>;

export const rolesOverviewSchema = z.object({
  /** False when Agent Roles isn't installed or is switched off. */
  available: z.boolean(),
  roles: z.array(roleSchema),
  teams: z.array(teamSchema),
  projects: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type RolesOverview = z.infer<typeof rolesOverviewSchema>;

const line = (max: number) =>
  z.string().trim().max(max).regex(/^[^\r\n]*$/, "must be one line");

// The limits are Agent Roles' own.
export const roleInputSchema = z.object({
  /** null creates a role. */
  id: z.string().min(1).nullable(),
  name: line(80).pipe(z.string().min(1)),
  description: line(300),
  instructions: z.string().trim().min(1).max(20_000),
});

/** A team built as steps: a step's roles work together, then hand on. */
export const teamInputSchema = z.object({
  name: line(80).pipe(z.string().min(1)),
  steps: z
    .array(
      z.object({
        // Agent Roles allows 16 inputs per node and 40 nodes per team.
        roles: z.array(z.string().min(1)).min(1).max(16),
        task: z.string().trim().max(10_000),
      }),
    )
    .min(1)
    .max(12)
    .refine(
      (steps) => steps.flatMap((step) => step.roles).length <= 40,
      "A team holds at most 40 roles.",
    ),
});

export const startSchema = z.object({
  slug: z.string().min(1),
  prompt: z.string().trim().min(1).max(50_000),
  projectId: z.string().min(1),
});

const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh",
  щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Agent Roles names roles and teams with a Latin short name for `bb role`. */
function slugFor(name: string, taken: Set<string>, fallback = "role"): string {
  const base =
    [...name.toLowerCase()]
      .map((char) => CYRILLIC[char] ?? char)
      .join("")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || fallback;
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

export function createRoles(bb: BbPluginApi) {
  const call = <T>(method: string, input: unknown, outputSchema: z.ZodType<T>) =>
    bb.sdk.plugins.callRpc({
      pluginId: PLUGIN_ID,
      method,
      input: input as never,
      outputSchema,
    });

  async function available(): Promise<boolean> {
    const { plugins } = await bb.sdk.plugins.list();
    return plugins.some(
      (plugin) => plugin.id === PLUGIN_ID && plugin.status === "running",
    );
  }

  const list = async () =>
    (await call("roles_list", null, z.object({ roles: z.array(roleSchema) })))
      .roles;

  async function overview(): Promise<RolesOverview> {
    if (!(await available())) {
      return { available: false, roles: [], teams: [], projects: [] };
    }
    const [roles, allTeams, projects] = await Promise.all([
      list(),
      teams(),
      bb.sdk.projects.list({ includePersonal: true }),
    ]);
    return {
      available: true,
      roles,
      teams: allTeams,
      projects: projects.map(({ id, name }) => ({ id, name })),
    };
  }

  async function save(input: z.infer<typeof roleInputSchema>): Promise<void> {
    const { id, name, description, instructions } = input;
    const roles = await list();
    const current = roles.find((role) => role.id === id);
    if (id !== null && current === undefined) {
      throw new Error("This role no longer exists.");
    }
    // Agent Roles resets every field an update leaves out, so send them all.
    const body = {
      slug:
        current?.slug ?? slugFor(name, new Set(roles.map((role) => role.slug))),
      name,
      description,
      instructions,
      providerId: current?.providerId ?? null,
      model: current?.model ?? null,
      reasoningLevel: current?.reasoningLevel ?? null,
      permissionMode: current?.permissionMode ?? null,
      color: current?.color ?? "gray",
    };
    await call(
      current === undefined ? "roles_create" : "roles_update",
      current === undefined ? body : { id, ...body },
      z.unknown(),
    );
  }

  async function remove(id: string): Promise<void> {
    await call("roles_delete", { id }, z.unknown());
  }

  const teams = async () =>
    (await call("teams_list", null, z.object({ teams: z.array(teamSchema) })))
      .teams;

  async function createTeam({ name, steps }: z.infer<typeof teamInputSchema>) {
    const [roles, existing] = await Promise.all([list(), teams()]);
    let previous: string[] = [];
    const nodes = steps.flatMap((step, s) => {
      const added = step.roles.map((slug, r) => {
        const role = roles.find((item) => item.slug === slug);
        if (role === undefined) throw new Error(`No role "${slug}".`);
        // {task} and {inputs} are filled in by Agent Roles when the team runs.
        const prompt = [
          step.task,
          "Task: {task}",
          previous.length > 0 ? "Results so far:\n{inputs}" : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        return {
          id: `s${s + 1}_${r + 1}`,
          roleSlug: slug,
          label: role.name,
          prompt,
          inputs: previous,
          final: s === steps.length - 1,
        };
      });
      previous = added.map((node) => node.id);
      return added;
    });
    const slug = slugFor(
      name,
      new Set(existing.map((team) => team.slug)),
      "team",
    );
    await call("teams_create", { slug, name, nodes }, z.unknown());
  }

  async function removeTeam(id: string): Promise<void> {
    await call("teams_delete", { id }, z.unknown());
  }

  async function start({ slug, prompt, projectId }: z.infer<typeof startSchema>) {
    return call(
      "role_spawn",
      { roleSlug: slug, prompt, projectId },
      z.object({ threadId: z.string() }),
    );
  }

  async function runTeam({ slug, prompt, projectId }: z.infer<typeof startSchema>) {
    await call("runs_start", { teamSlug: slug, task: prompt, projectId }, z.unknown());
  }

  bb.ui.registerMentionProvider({
    id: MENTION_PROVIDER,
    label: "Agents",
    async search({ query }) {
      if (!(await available())) return [];
      const needle = query.trim().toLowerCase();
      return (await list())
        .filter((role) =>
          `${role.name} ${role.slug} ${role.description}`
            .toLowerCase()
            .includes(needle),
        )
        .map((role) => ({
          id: role.slug,
          title: role.name,
          subtitle: role.description,
          icon: "Bot",
        }));
    },
    async resolve(slug) {
      const role = (await list()).find((item) => item.slug === slug);
      if (role === undefined) {
        throw new Error("This role no longer exists. Remove it from the message.");
      }
      return {
        context: `The user addressed this message to their agent "${role.name}". Take on this role for the message and its follow-ups, until the user addresses another agent or ends the role. The user's own requests take priority over the role.\n\n<role>\n${role.instructions}\n</role>`,
      };
    },
  });

  return { overview, save, remove, createTeam, removeTeam, start, runTeam };
}
