// Context window limits per provider and model. bb has no setting for this, so
// the limit reaches each provider's CLI as a launch variable through
// bb.providers.experimental_contributeEnv. A model with no rule gets nothing,
// and the provider behaves as it does without this plugin.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const run = promisify(execFile);
const KEY = "contextWindows";
const CACHE_MS = 10 * 60_000;

/** How a provider takes the limit. */
type Kind = "claude" | "codex" | "opencode" | "antigravity";
const KINDS: Record<string, Kind> = {
  "claude-code": "claude",
  codex: "codex",
  "acp-opencode": "opencode",
  "antigravity-plus": "antigravity",
  "acp-antigravity": "antigravity",
};

const NOTES: Record<Kind, string> = {
  claude:
    "Claude Code compacts the conversation once it reaches this size (CLAUDE_CODE_AUTO_COMPACT_WINDOW). Applies from the next turn.",
  codex:
    "Codex uses this as the model's window (model_context_window). Codex can go above the default, up to the model's maximum. Applies when a thread starts or resumes.",
  opencode:
    "OpenCode uses this as the model's window (limit.context), set for bb threads only; your opencode.json is not changed. Applies when a thread starts or resumes.",
  antigravity:
    "Antigravity compacts once it reaches this size (AGY_CLI_AUTO_COMPACT_OVERRIDE). Not yet confirmed that agy honors it in the mode bb runs it in. Applies when a thread starts or resumes.",
};

const ruleSchema = z.object({
  all: z.number().int().positive().nullable(),
  models: z.record(z.string(), z.number().int().positive()),
});
const rulesSchema = z.record(z.string(), ruleSchema);
type Rules = z.infer<typeof rulesSchema>;

export const modelWindowSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** What the provider uses with no rule; null when unknown. */
  default: z.number().nullable(),
  /** The largest value the model accepts. */
  max: z.number().nullable(),
  /** This model's own rule. */
  value: z.number().nullable(),
});
export const providerWindowSchema = z.object({
  id: z.string(),
  name: z.string(),
  supported: z.boolean(),
  note: z.string(),
  min: z.number(),
  /** The limit for every model without its own rule. */
  all: z.number().nullable(),
  models: z.array(modelWindowSchema),
  /** True when the list has only models with a rule, picked from a long catalog. */
  searchable: z.boolean(),
  error: z.string().nullable(),
});
export type ProviderWindow = z.infer<typeof providerWindowSchema>;
export type ModelWindow = z.infer<typeof modelWindowSchema>;

interface Known {
  default: number;
  max: number;
  output?: number;
}

const MIN: Record<Kind, number> = {
  // Claude Code ignores small values; 100k is safely above its minimum.
  claude: 100_000,
  codex: 64_000,
  opencode: 32_000,
  antigravity: 64_000,
};

/** Claude models bb lists; Haiku has 200k, the others 1M. */
function claudeKnown(model: string): Known {
  const size = /haiku/i.test(model) ? 200_000 : 1_000_000;
  return { default: size, max: size };
}

function antigravityKnown(model: string): Known | null {
  if (/^gemini/i.test(model)) return { default: 1_048_576, max: 1_048_576 };
  if (/^claude/i.test(model)) return { default: 1_000_000, max: 1_000_000 };
  return null;
}

const codexCacheSchema = z.object({
  models: z.array(
    z.object({
      slug: z.string(),
      context_window: z.number().nullish(),
      max_context_window: z.number().nullish(),
    }),
  ),
});

const opencodeModelSchema = z.object({
  id: z.string(),
  providerID: z.string(),
  limit: z.object({ context: z.number(), output: z.number().optional() }),
});

/** Reads `opencode models --verbose`: a name line, then that model as JSON. */
function parseOpencode(text: string): Map<string, Known> {
  const out = new Map<string, Known>();
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length) {
    if (lines[i] !== "{") {
      i++;
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < lines.length; j++) {
      for (const ch of lines[j]!) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
      }
      if (depth === 0) break;
    }
    try {
      const parsed = opencodeModelSchema.safeParse(
        JSON.parse(lines.slice(i, j + 1).join("\n")),
      );
      if (parsed.success) {
        const { id, providerID, limit } = parsed.data;
        out.set(`${providerID}/${id}`, {
          default: limit.context,
          max: limit.context,
          output: limit.output,
        });
      }
    } catch {
      // One unreadable model leaves the others.
    }
    i = j + 1;
  }
  return out;
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${+(value / 1_000_000).toFixed(2)}M`;
  return `${Math.round(value / 1000)}k`;
}

export function createContextWindows(bb: BbPluginApi) {
  const read = async (): Promise<Rules> => {
    const parsed = rulesSchema.safeParse(await bb.storage.kv.get(KEY));
    return parsed.success ? parsed.data : {};
  };

  let codexCache: { at: number; map: Map<string, Known> } | null = null;
  async function codexKnown(): Promise<Map<string, Known>> {
    if (codexCache && Date.now() - codexCache.at < CACHE_MS) return codexCache.map;
    const map = new Map<string, Known>();
    try {
      const raw = await readFile(join(homedir(), ".codex/models_cache.json"), "utf8");
      const parsed = codexCacheSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        for (const m of parsed.data.models) {
          if (!m.context_window) continue;
          map.set(m.slug, {
            default: m.context_window,
            max: Math.max(m.context_window, m.max_context_window ?? 0),
          });
        }
      }
    } catch {
      // Without the cache Codex models show no default.
    }
    codexCache = { at: Date.now(), map };
    return map;
  }

  let opencodeCache: { at: number; map: Map<string, Known> } | null = null;
  async function opencodeKnown(): Promise<Map<string, Known>> {
    if (opencodeCache && Date.now() - opencodeCache.at < CACHE_MS) {
      return opencodeCache.map;
    }
    let map = new Map<string, Known>();
    try {
      const { stdout } = await run("opencode", ["models", "--verbose"], {
        timeout: 30_000,
        maxBuffer: 64 * 1024 * 1024,
        cwd: homedir(),
        env: { ...process.env, PATH: `${join(homedir(), ".local/bin")}:${process.env.PATH ?? ""}` },
      });
      map = parseOpencode(stdout);
    } catch (error) {
      bb.log.warn(`opencode models: ${String(error)}`);
    }
    opencodeCache = { at: Date.now(), map };
    return map;
  }

  async function known(kind: Kind, model: string): Promise<Known | null> {
    if (kind === "claude") return claudeKnown(model);
    if (kind === "antigravity") return antigravityKnown(model);
    if (kind === "codex") return (await codexKnown()).get(model) ?? null;
    return (await opencodeKnown()).get(model) ?? null;
  }

  /** The limit for a model, or null when the provider's own applies. */
  async function limitFor(providerId: string, model: string | null) {
    const kind = KINDS[providerId];
    if (!kind) return null;
    const rule = (await read())[providerId];
    if (!rule) return null;
    const info = model ? await known(kind, model) : null;
    let value = (model ? rule.models[model] : undefined) ?? rule.all;
    if (value === null || value === undefined) return null;
    if (info) value = Math.min(value, info.max);
    value = Math.max(value, MIN[kind]);
    if (info && value === info.default) return null;
    return { kind, value, info };
  }

  async function threadModel(threadId: string | null): Promise<string | null> {
    if (!threadId) return null;
    try {
      const options = await bb.sdk.threads.defaultExecutionOptions({ threadId });
      return options?.model ?? null;
    } catch {
      return null;
    }
  }

  function register() {
    for (const providerId of Object.keys(KINDS)) {
      bb.providers.experimental_contributeEnv(providerId, async (context) => {
        // Listing models or checking the install serves no thread.
        if (!context.threadId) return [];
        const model = await threadModel(context.threadId);
        const limit = await limitFor(providerId, model);
        if (!limit) return [];
        const { kind, value, info } = limit;
        const reason = `My BB → Providers: context window ${formatTokens(value)}`;
        if (kind === "claude") {
          return [
            { name: "CLAUDE_CODE_AUTO_COMPACT_WINDOW", value: String(value), reason, recordValue: true },
          ];
        }
        if (kind === "antigravity") {
          return [
            { name: "AGY_CLI_AUTO_COMPACT_OVERRIDE", value: String(value), reason, recordValue: true },
          ];
        }
        if (kind === "codex") {
          return [
            { name: "BB_CODEX_BRIDGE_APP_SERVER_COMMAND", value: "codex", reason, recordValue: true },
            {
              name: "BB_CODEX_BRIDGE_APP_SERVER_ARGS",
              value: JSON.stringify(["-c", `model_context_window=${value}`, "app-server"]),
              reason,
              recordValue: true,
            },
          ];
        }
        // OpenCode: "<provider>/<model>"; the model id itself may hold slashes.
        if (!model || !model.includes("/")) return [];
        const slash = model.indexOf("/");
        const limitJson: { context: number; output?: number } = { context: value };
        if (info?.output) limitJson.output = Math.min(info.output, value);
        const config = {
          provider: {
            [model.slice(0, slash)]: {
              models: { [model.slice(slash + 1)]: { limit: limitJson } },
            },
          },
        };
        return [
          { name: "OPENCODE_CONFIG_CONTENT", value: JSON.stringify(config), reason, recordValue: true },
        ];
      });
    }
  }

  async function overview(): Promise<ProviderWindow[]> {
    const rules = await read();
    const providers = await bb.sdk.providers.list();
    const out: ProviderWindow[] = [];
    for (const provider of providers) {
      const kind = KINDS[provider.id];
      const rule = rules[provider.id] ?? { all: null, models: {} };
      if (!kind) {
        out.push({
          id: provider.id,
          name: provider.displayName,
          supported: false,
          note: "This provider has no setting for the context window.",
          min: 0,
          all: null,
          models: [],
          searchable: false,
          error: null,
        });
        continue;
      }
      let models: { id: string; displayName: string }[] = [];
      let error: string | null = null;
      try {
        const result = await bb.sdk.providers.models({
          providerId: provider.id,
          preferCached: true,
        });
        models = result.models;
        if (result.modelLoadError) {
          error = result.modelLoadError.detail ?? result.modelLoadError.code;
        }
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
      // Aliases such as "opus" name another listed model.
      if (kind === "claude") models = models.filter((m) => m.id.includes("-"));
      const searchable = models.length > 30;
      // From a long catalog show OpenCode's own models (Zen and Go) and the
      // ones with a value; the rest are found by search.
      const shown = searchable
        ? models.filter(
            (m) => m.id in rule.models || /^opencode(-go)?\//.test(m.id),
          )
        : models;
      const rows: ModelWindow[] = [];
      for (const m of shown) {
        const info = await known(kind, m.id);
        rows.push({
          id: m.id,
          name: m.displayName || m.id,
          default: info?.default ?? null,
          max: info?.max ?? null,
          value: rule.models[m.id] ?? null,
        });
      }
      out.push({
        id: provider.id,
        name: provider.displayName,
        supported: true,
        note: NOTES[kind],
        min: MIN[kind],
        all: rule.all,
        models: rows,
        searchable,
        error,
      });
    }
    return out;
  }

  /** Models of a long catalog that match the text, for adding a rule. */
  async function search(providerId: string, text: string): Promise<ModelWindow[]> {
    const kind = KINDS[providerId];
    if (!kind) return [];
    const { models } = await bb.sdk.providers.models({ providerId, preferCached: true });
    const needle = text.trim().toLowerCase();
    const hits = models
      .filter((m) => `${m.id} ${m.displayName}`.toLowerCase().includes(needle))
      .slice(0, 20);
    const rows: ModelWindow[] = [];
    for (const m of hits) {
      const info = await known(kind, m.id);
      rows.push({
        id: m.id,
        name: m.displayName || m.id,
        default: info?.default ?? null,
        max: info?.max ?? null,
        value: null,
      });
    }
    return rows;
  }

  /** model null sets the limit for every model; value null removes the rule. */
  async function set(providerId: string, model: string | null, value: number | null) {
    if (!KINDS[providerId]) throw new Error(`${providerId} has no context window setting.`);
    const rules = await read();
    const rule = rules[providerId] ?? { all: null, models: {} };
    if (model === null) rule.all = value;
    else if (value === null) delete rule.models[model];
    else rule.models[model] = value;
    if (rule.all === null && Object.keys(rule.models).length === 0) {
      delete rules[providerId];
    } else {
      rules[providerId] = rule;
    }
    await bb.storage.kv.set(KEY, rules);
  }

  return { register, overview, search, set };
}
