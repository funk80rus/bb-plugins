// Decides whether a message may reach a subagent on the model it asks for.
import type { MessageDispatchHookContext } from "@get-bb/plugin-sdk";

export interface AllowedModel {
  providerId: string;
  model: string;
  /** The name to show when the provider's own list cannot be read. */
  name: string;
}

/** The part of bb's dispatch context the decision needs. */
export type Dispatch = Pick<
  MessageDispatchHookContext,
  | "initiator"
  | "origin"
  | "originPluginId"
  | "parentThreadId"
  | "senderThreadId"
> & {
  thread: { id: string; status: string };
  requestedExecution: { providerId: string; model: string | null };
  executionSources: { model: string | null };
};

export const sameModel = (
  a: { providerId: string; model: string | null },
  b: { providerId: string; model: string | null },
) => a.providerId === b.providerId && a.model === b.model;

/**
 * bb records every first message as the user's, so who started a thread shows
 * only in where the request came from: the user works in the app, agents use
 * the CLI or the SDK. A plugin acts for an agent when it adds a child thread
 * (a role, a team step); without a parent it is an automation or its own chat.
 */
function startedByAgent(ctx: Dispatch): boolean {
  if (ctx.initiator === "system") return false;
  if (ctx.senderThreadId !== null) return true;
  if (ctx.origin === "app") return false;
  if (ctx.origin === "plugin") return ctx.parentThreadId !== null;
  return true;
}

/** True when the message must be rejected. */
export async function isBlocked(
  ctx: Dispatch,
  allowed: readonly AllowedModel[],
  /** The model of the thread's latest turn, null when it cannot be told. */
  lastModel: (threadId: string) => Promise<string | null>,
): Promise<boolean> {
  const wanted = ctx.requestedExecution;
  if (allowed.length === 0) return false;
  if (allowed.some((entry) => sameModel(entry, wanted))) return false;
  if (ctx.thread.status === "pending") return startedByAgent(ctx);

  // A thread that already works keeps its model; an agent may not move it to
  // one that is not on the list.
  if (ctx.senderThreadId === null) return false;
  // In a thread of the user, a new model without an explicit choice in the
  // message means the user picked it in the app.
  if (ctx.parentThreadId === null && ctx.executionSources.model !== "explicit") {
    return false;
  }
  const last = await lastModel(ctx.thread.id);
  return last !== null && last !== wanted.model;
}

export function listText(allowed: readonly AllowedModel[]): string {
  return allowed
    .map(({ providerId, model }) => `--provider ${providerId} --model ${model}`)
    .join("\n");
}

export function rejection(
  wanted: { providerId: string; model: string | null },
  allowed: readonly AllowedModel[],
): string {
  // One line: the CLI joins the lines of an error.
  const choices = listText(allowed).split("\n").join("; ");
  return `${wanted.providerId}/${wanted.model ?? "(no model)"} is not on the user's list of subagent models. Use one of these: ${choices}. The user edits the list in My BB > Agents > Subagents. Do not work around it: if none of these fits, ask the user.`;
}

export const INSTRUCTIONS =
  "The user limits which models subagents may run on. When the user asks you to start a bb thread or subagent, run `bb subagents list` first and pass one of its models with `--provider` and `--model`; bb rejects any other model. Without `--model` a child thread takes its parent's model, which may not be on the list. This limit is not a request to start subagents.";
