// Codex rate-limit resets. OpenAI sometimes grants a ChatGPT account a reset
// credit; Codex's app-server lists them (account/rateLimits/read) and spends
// one (account/rateLimitResetCredit/consume). Each call starts a short-lived
// `codex app-server` with the login of this machine and stops it after.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";

const TIMEOUT_MS = 30_000;
const CACHE_MS = 5 * 60_000;

const creditSchema = z.object({
  id: z.string(),
  status: z.string(),
  title: z.string().nullish(),
  description: z.string().nullish(),
  expiresAt: z.number().nullish(),
});
const limitsSchema = z.object({
  rateLimitResetCredits: z
    .object({
      availableCount: z.number(),
      credits: z.array(creditSchema).nullish(),
    })
    .nullish(),
});
const accountSchema = z.object({
  account: z.object({ email: z.string().nullish() }).passthrough().nullish(),
});

export const codexResetsSchema = z.object({
  /** Email of the ChatGPT login Codex uses here, when Codex reports it. */
  email: z.string().nullable(),
  available: z.number(),
  credits: z.array(
    z.object({
      id: z.string(),
      title: z.string().nullable(),
      description: z.string().nullable(),
      /** Milliseconds since the epoch, or null when it does not expire. */
      expiresAt: z.number().nullable(),
    }),
  ),
});
export type CodexResets = z.infer<typeof codexResetsSchema>;

export const codexResetOutcomeSchema = z.enum([
  "reset",
  "nothingToReset",
  "noCredit",
  "alreadyRedeemed",
]);

/** Sends requests to one `codex app-server` in order, then stops it. */
async function withAppServer<T>(
  work: (call: (method: string, params: unknown) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  const child = spawn("codex", ["app-server"], {
    stdio: ["pipe", "pipe", "ignore"],
    env: { ...process.env, PATH: `${join(homedir(), ".local/bin")}:${process.env.PATH ?? ""}` },
  });
  const waiting = new Map<number, (message: { result?: unknown; error?: { message?: string } }) => void>();
  let failed: Error | null = null;
  const fail = (error: Error) => {
    failed ??= error;
    for (const done of waiting.values()) done({ error: { message: error.message } });
    waiting.clear();
  };
  child.on("error", (error) => fail(new Error(`Codex could not start: ${error.message}`)));
  child.on("exit", () => fail(new Error("Codex stopped before it answered.")));
  createInterface({ input: child.stdout! }).on("line", (line) => {
    try {
      const message = JSON.parse(line);
      const done = waiting.get(message?.id);
      if (done) {
        waiting.delete(message.id);
        done(message);
      }
    } catch {
      // Not a JSON-RPC line; Codex prints nothing else we need.
    }
  });
  let next = 0;
  const call = (method: string, params: unknown) =>
    new Promise<unknown>((resolve, reject) => {
      if (failed) return reject(failed);
      const id = ++next;
      waiting.set(id, (message) =>
        message.error
          ? reject(new Error(message.error.message ?? `${method} failed.`))
          : resolve(message.result),
      );
      child.stdin!.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  const timer = setTimeout(() => fail(new Error("Codex did not answer in 30 s.")), TIMEOUT_MS);
  try {
    await call("initialize", { clientInfo: { name: "my-bb", version: "1" } });
    child.stdin!.write(`${JSON.stringify({ method: "initialized" })}\n`);
    return await work(call);
  } finally {
    clearTimeout(timer);
    child.kill();
  }
}

async function read(): Promise<CodexResets> {
  return withAppServer(async (call) => {
    const limits = limitsSchema.parse(await call("account/rateLimits/read", null));
    const account = accountSchema.safeParse(await call("account/read", {}).catch(() => null));
    const summary = limits.rateLimitResetCredits;
    return {
      email: (account.success && account.data.account?.email) || null,
      available: summary?.availableCount ?? 0,
      credits: (summary?.credits ?? [])
        .filter((credit) => credit.status === "available")
        .map((credit) => ({
          id: credit.id,
          title: credit.title ?? null,
          description: credit.description ?? null,
          expiresAt: credit.expiresAt == null ? null : credit.expiresAt * 1000,
        })),
    };
  });
}

export function createCodexResets() {
  let cache: { at: number; value: CodexResets } | null = null;
  return {
    async get(refresh: boolean): Promise<CodexResets> {
      if (!refresh && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
      const value = await read();
      cache = { at: Date.now(), value };
      return value;
    },
    /** Spends the credit, or the next one Codex picks when no id is given. */
    async use(creditId: string | null) {
      const outcome = await withAppServer(async (call) => {
        const result = z
          .object({ outcome: codexResetOutcomeSchema })
          .parse(
            await call("account/rateLimitResetCredit/consume", {
              creditId,
              idempotencyKey: randomUUID(),
            }),
          );
        return result.outcome;
      });
      cache = null;
      return outcome;
    },
  };
}
