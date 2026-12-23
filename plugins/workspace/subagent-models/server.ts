// Subagent models: the user's list of models agents may start subagents on.
// Everything it does to bb ends when the plugin is off: the check, the note to
// agents and the `bb subagents` command. The list itself stays in storage.
import {
  cliCommand,
  defineCli,
  defineRpcContract,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  INSTRUCTIONS,
  isBlocked,
  listText,
  rejection,
  sameModel,
  type AllowedModel,
} from "./lib/policy.ts";

const allowedSchema = z.object({
  providerId: z.string().min(1).max(200),
  model: z.string().min(1).max(500),
  name: z.string().min(1).max(500),
});
const providerSchema = z.object({
  id: z.string(),
  name: z.string(),
  models: z.array(z.object({ model: z.string(), name: z.string() })),
  error: z.string().nullable(),
});

export const rpcContract = defineRpcContract({
  allowed: { input: z.null(), output: z.array(allowedSchema) },
  /** Every provider with the models it offers now. */
  catalog: { input: z.null(), output: z.array(providerSchema) },
  set_allowed: {
    input: allowedSchema.extend({ allowed: z.boolean() }),
    output: z.array(allowedSchema),
  },
});

const LIST = "allowed";
const message = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

export default async function plugin(bb: BbPluginApi) {
  // Kept in memory: bb asks before every message and waits for the answer.
  let allowed: AllowedModel[] = z
    .array(allowedSchema)
    .parse((await bb.storage.kv.get<unknown>(LIST)) ?? []);
  let saving: Promise<unknown> = Promise.resolve();

  function setAllowed({
    allowed: on,
    ...entry
  }: AllowedModel & { allowed: boolean }): Promise<AllowedModel[]> {
    const save = saving.then(async () => {
      const rest = allowed.filter((other) => !sameModel(other, entry));
      const next = on ? [...rest, entry] : rest;
      await bb.storage.kv.set(LIST, next);
      allowed = next;
      return next;
    });
    saving = save.catch(() => undefined);
    return save;
  }

  async function lastModel(threadId: string): Promise<string | null> {
    try {
      const [event] = await bb.sdk.threads.events.list({
        threadId,
        types: ["client/turn/requested"],
        order: "desc",
        limit: 1,
      });
      const parsed = z
        .object({ data: z.object({ execution: z.object({ model: z.string() }) }) })
        .safeParse(event);
      return parsed.success ? parsed.data.data.execution.model : null;
    } catch (cause) {
      bb.log.warn(`Could not read the model of ${threadId}: ${message(cause)}`);
      return null;
    }
  }

  bb.experimental_hooks.on("message.dispatch", async (ctx) => {
    if (!(await isBlocked(ctx, allowed, lastModel))) return { action: "proceed" };
    const { providerId, model } = ctx.requestedExecution;
    bb.log.info(`Rejected a subagent on ${providerId}/${model}`);
    return { action: "reject", message: rejection({ providerId, model }, allowed) };
  });

  bb.agents.contributeInstructions(() =>
    allowed.length === 0 ? null : INSTRUCTIONS,
  );

  bb.cli.register(
    defineCli({
      name: "subagents",
      summary: "Models the user allows for subagents",
      commands: {
        list: cliCommand({
          summary: "Print the models you may start a subagent on",
          run: () => ({
            exitCode: 0,
            stdout:
              allowed.length === 0
                ? "No limit: any model may be used."
                : listText(allowed),
          }),
        }),
      },
    }),
  );

  bb.rpc.register(rpcContract, {
    allowed: () => allowed,
    set_allowed: (input) => setAllowed(input),
    catalog: async () => {
      const providers = await bb.sdk.providers.list();
      return Promise.all(
        providers.map(async ({ id, displayName }) => {
          try {
            const { models } = await bb.sdk.providers.models({
              providerId: id,
              preferCached: true,
            });
            return {
              id,
              name: displayName,
              models: models.map((entry) => ({
                model: entry.model,
                name: entry.displayName,
              })),
              error: null,
            };
          } catch (cause) {
            return { id, name: displayName, models: [], error: message(cause) };
          }
        }),
      );
    },
  });
}
