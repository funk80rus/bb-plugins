import { createHash } from "node:crypto";
import {
  defineRpcContract,
  type BbPluginApi,
  type PluginThreadEventPayloads,
} from "@get-bb/plugin-sdk";

type PendingInteraction =
  PluginThreadEventPayloads["interaction.pending"]["interaction"];
import { z } from "zod";
import {
  analyzeLocally,
  normalizeMatchText,
  unwrapShellCommand,
} from "./lib/analyzer";
import {
  generateAiExplanation,
  type AiProviderChoice,
} from "./lib/ai-explainer";
import { readThreadContext } from "./lib/context";
import {
  approvalKindSchema,
  explanationRecordSchema,
  type ApprovalSnapshot,
  type ExplanationRecord,
} from "./lib/types";

export const rpcContract = defineRpcContract({
  getForThreads: {
    input: z.object({
      threadIds: z.array(z.string().min(1)).max(12),
    }),
    output: z.object({
      items: z.array(explanationRecordSchema),
    }),
  },
  explainInline: {
    input: z.object({
      threadId: z.string().nullable(),
      kind: approvalKindSchema,
      command: z.string().nullable(),
      title: z.string().nullable(),
      detail: z.string().nullable(),
      forceRefresh: z.boolean().optional(),
    }),
    output: z.object({
      item: explanationRecordSchema,
    }),
  },
  refresh: {
    input: z.object({
      id: z.string().min(1),
    }),
    output: z.object({
      item: explanationRecordSchema.nullable(),
    }),
  },
  getById: {
    input: z.object({
      id: z.string().min(1),
    }),
    output: z.object({
      item: explanationRecordSchema.nullable(),
    }),
  },
});

const MAX_CACHE_ENTRIES = 120;

interface CacheEntry {
  record: ExplanationRecord;
  snapshot: ApprovalSnapshot;
}

function summarizeSessionGrant(
  grant: {
    fileSystem?: { read: string[]; write: string[] } | null;
    network?: { enabled: boolean | null } | null;
  } | null | undefined,
): string | null {
  if (!grant) return null;
  const parts: string[] = [];
  if (grant.fileSystem?.write?.length) {
    parts.push(`запись: ${grant.fileSystem.write.slice(0, 2).join(", ")}`);
  }
  if (grant.fileSystem?.read?.length) {
    parts.push(`чтение: ${grant.fileSystem.read.slice(0, 2).join(", ")}`);
  }
  if (grant.network?.enabled === true) {
    parts.push("сеть");
  }
  return parts.length > 0 ? parts.join("; ") : null;
}

function extractApprovalSnapshot(
  interaction: PendingInteraction,
): ApprovalSnapshot | null {
  if (interaction.payload.kind !== "approval") return null;
  const { payload } = interaction;
  const subject = payload.subject;
  if (subject.kind === "plan") return null;

  if (subject.kind === "command") {
    return {
      id: interaction.id,
      threadId: interaction.threadId,
      kind: "command",
      command: subject.command,
      cwd: subject.cwd,
      reason: payload.reason,
      toolName: null,
      title: payload.reason ?? null,
      detail: null,
      writeScope: null,
      readPaths: [],
      writePaths: [],
      networkEnabled: false,
      sessionGrantSummary: summarizeSessionGrant(subject.sessionGrant),
    };
  }

  if (subject.kind === "file_change") {
    return {
      id: interaction.id,
      threadId: interaction.threadId,
      kind: "file_change",
      command: null,
      cwd: null,
      reason: payload.reason,
      toolName: null,
      title: payload.reason ?? "Do you want to make these changes?",
      detail: subject.writeScope,
      writeScope: subject.writeScope,
      readPaths: [],
      writePaths: [],
      networkEnabled: false,
      sessionGrantSummary: summarizeSessionGrant(subject.sessionGrant),
    };
  }

  if (subject.kind === "permission_grant") {
    return {
      id: interaction.id,
      threadId: interaction.threadId,
      kind: "permission_grant",
      command: null,
      cwd: null,
      reason: payload.reason,
      toolName: subject.toolName,
      title: payload.reason ?? "Do you want to grant this permission?",
      detail: null,
      writeScope: null,
      readPaths: subject.permissions.fileSystem?.read ?? [],
      writePaths: subject.permissions.fileSystem?.write ?? [],
      networkEnabled: subject.permissions.network?.enabled === true,
      sessionGrantSummary: summarizeSessionGrant(subject.permissions),
    };
  }

  // tool_use
  return {
    id: interaction.id,
    threadId: interaction.threadId,
    kind: "tool_use",
    command: null,
    cwd: null,
    reason: payload.reason,
    toolName: subject.tool,
    title:
      subject.presentation.title ??
      subject.presentation.label.pending ??
      subject.tool,
    detail: subject.presentation.detail ?? null,
    writeScope: null,
    readPaths: [],
    writePaths: [],
    networkEnabled: false,
    sessionGrantSummary: null,
  };
}

function buildMatchKey(snapshot: ApprovalSnapshot): string {
  if (snapshot.kind === "command") {
    const raw = snapshot.command ?? "";
    const unwrapped = unwrapShellCommand(raw);
    return `command:${normalizeMatchText(unwrapped)}`;
  }
  if (snapshot.kind === "tool_use") {
    return `tool_use:${normalizeMatchText(snapshot.toolName ?? snapshot.title)}`;
  }
  return `${snapshot.kind}:${normalizeMatchText(snapshot.title ?? snapshot.writeScope ?? snapshot.detail)}`;
}

function buildSyntheticId(
  threadId: string | null,
  kind: string,
  command: string | null,
  title: string | null,
  detail: string | null,
): string {
  const hash = createHash("sha256")
    .update([threadId ?? "", kind, command ?? "", title ?? "", detail ?? ""].join("\0"))
    .digest("hex")
    .slice(0, 16);
  return `inline_${hash}`;
}

export default function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    enabled: {
      type: "boolean",
      label: "Explain risky commands in approval popups",
      description:
        "Show a concise explanation of what a command does, why the agent needs it, and potential risks inside approval popups.",
      default: false,
    },
    aiEnrichment: {
      type: "boolean",
      label: "AI context explanation in approvals",
      description:
        "Use a fast local AI helper (Codex / Claude CLI) with the thread context to explain the agent's exact intent.",
      default: false,
    },
    aiProvider: {
      type: "select",
      label: "AI helper backend",
      description:
        "CLI helper used for contextual explanations. Auto tries Codex first, then Claude Haiku.",
      options: ["auto", "codex", "claude"],
      default: "auto",
    },
  });

  const cache = new Map<string, CacheEntry>();
  const inFlightAi = new Map<string, AbortController>();
  let lifecycleController = new AbortController();

  bb.background.service("lifecycle", {
    async start(signal) {
      lifecycleController = new AbortController();
      await new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
          return;
        }
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      lifecycleController.abort();
      for (const ctrl of inFlightAi.values()) {
        ctrl.abort();
      }
      inFlightAi.clear();
    },
  });

  function pruneCache() {
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (!oldestKey) break;
      cache.delete(oldestKey);
    }
  }

  function publishUpdate(record: ExplanationRecord) {
    try {
      bb.realtime.publish("updated", {
        id: record.id,
        threadId: record.threadId,
      });
    } catch {
      // Realtime publish is best-effort.
    }
  }

  async function readConfig(): Promise<{
    enabled: boolean;
    aiEnrichment: boolean;
    aiProvider: AiProviderChoice;
  }> {
    const vals = await settings.get();
    const provider =
      vals.aiProvider === "codex" || vals.aiProvider === "claude"
        ? vals.aiProvider
        : "auto";
    return {
      enabled: vals.enabled === true,
      aiEnrichment: vals.aiEnrichment === true,
      aiProvider: provider,
    };
  }

  function triggerAiEnrichment(
    snapshot: ApprovalSnapshot,
    provider: AiProviderChoice,
    force = false,
  ) {
    const existing = cache.get(snapshot.id);
    if (!existing) return;
    if (!force && (existing.record.source === "ai" || inFlightAi.has(snapshot.id))) {
      return;
    }

    const prevCtrl = inFlightAi.get(snapshot.id);
    if (prevCtrl) prevCtrl.abort();

    const ctrl = new AbortController();
    inFlightAi.set(snapshot.id, ctrl);

    const onLifecycleAbort = () => ctrl.abort();
    lifecycleController.signal.addEventListener("abort", onLifecycleAbort, {
      once: true,
    });

    existing.record = {
      ...existing.record,
      loadingAi: true,
      updatedAt: Date.now(),
    };
    publishUpdate(existing.record);

    void (async () => {
      try {
        const ctx = await readThreadContext(bb, snapshot.threadId);
        if (ctrl.signal.aborted) return;

        // Re-enrich local purpose with freshly read context if still local
        const refreshedLocal = analyzeLocally(snapshot, ctx);
        const curBeforeAi = cache.get(snapshot.id);
        if (curBeforeAi && curBeforeAi.record.source === "local" && refreshedLocal.purpose && !curBeforeAi.record.purpose) {
          curBeforeAi.record = {
            ...curBeforeAi.record,
            purpose: refreshedLocal.purpose,
            updatedAt: Date.now(),
          };
          publishUpdate(curBeforeAi.record);
        }

        const aiResult = await generateAiExplanation(
          snapshot,
          ctx,
          provider,
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;

        const current = cache.get(snapshot.id);
        if (!current) return;

        if (aiResult) {
          current.record = {
            ...current.record,
            summary: aiResult.summary,
            purpose: aiResult.purpose ?? current.record.purpose,
            risk: aiResult.risk ?? current.record.risk,
            riskNote:
              aiResult.riskNote !== undefined
                ? aiResult.riskNote
                : current.record.riskNote,
            source: "ai",
            loadingAi: false,
            updatedAt: Date.now(),
          };
        } else {
          current.record = {
            ...current.record,
            loadingAi: false,
            updatedAt: Date.now(),
          };
        }
        publishUpdate(current.record);
      } catch (err) {
        bb.log.warn(
          `AI approval explanation failed for ${snapshot.id}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        const current = cache.get(snapshot.id);
        if (current) {
          current.record = {
            ...current.record,
            loadingAi: false,
            updatedAt: Date.now(),
          };
          publishUpdate(current.record);
        }
      } finally {
        lifecycleController.signal.removeEventListener("abort", onLifecycleAbort);
        if (inFlightAi.get(snapshot.id) === ctrl) {
          inFlightAi.delete(snapshot.id);
        }
      }
    })();
  }

  async function ensureExplanation(
    snapshot: ApprovalSnapshot,
    options?: { forceRefresh?: boolean },
  ): Promise<ExplanationRecord> {
    const cfg = await readConfig();
    const existing = cache.get(snapshot.id);

    if (existing && !options?.forceRefresh) {
      if (
        cfg.aiEnrichment &&
        existing.record.source === "local" &&
        !existing.record.loadingAi &&
        !inFlightAi.has(snapshot.id)
      ) {
        triggerAiEnrichment(snapshot, cfg.aiProvider, false);
      }
      return existing.record;
    }

    const local = analyzeLocally(snapshot, null);
    const record: ExplanationRecord = {
      id: snapshot.id,
      threadId: snapshot.threadId,
      kind: snapshot.kind,
      matchKey: buildMatchKey(snapshot),
      command: snapshot.command,
      title: snapshot.title,
      summary: local.summary,
      purpose: local.purpose,
      risk: local.risk,
      riskNote: local.riskNote,
      tags: local.tags,
      source: "local",
      loadingAi: cfg.aiEnrichment,
      updatedAt: Date.now(),
    };

    cache.set(snapshot.id, { record, snapshot });
    pruneCache();

    if (cfg.aiEnrichment) {
      triggerAiEnrichment(snapshot, cfg.aiProvider, Boolean(options?.forceRefresh));
    } else {
      // Even when AI is off, enrich purpose from thread context asynchronously
      void (async () => {
        const ctx = await readThreadContext(bb, snapshot.threadId);
        const cur = cache.get(snapshot.id);
        if (!cur || !ctx) return;
        const enriched = analyzeLocally(snapshot, ctx);
        if (enriched.purpose && enriched.purpose !== cur.record.purpose) {
          cur.record = {
            ...cur.record,
            purpose: enriched.purpose,
            updatedAt: Date.now(),
          };
          publishUpdate(cur.record);
        }
      })();
    }

    return record;
  }

  bb.events.on("interaction.pending", async ({ interaction }) => {
    const cfg = await readConfig();
    if (!cfg.enabled) return;
    const snapshot = extractApprovalSnapshot(interaction);
    if (!snapshot) return;
    const record = await ensureExplanation(snapshot);
    publishUpdate(record);
  });

  bb.rpc.register(rpcContract, {
    async getForThreads({ threadIds }) {
      const uniqueIds = [...new Set(threadIds)].slice(0, 12);
      const items: ExplanationRecord[] = [];
      const seen = new Set<string>();

      await Promise.all(
        uniqueIds.map(async (threadId) => {
          try {
            const res = await bb.sdk.threads.interactions.list({ threadId });
            const list = Array.isArray(res)
              ? res
              : Array.isArray((res as { interactions?: PendingInteraction[] }).interactions)
                ? (res as { interactions: PendingInteraction[] }).interactions
                : [];
            for (const interaction of list) {
              if (interaction.status !== "pending") continue;
              const snapshot = extractApprovalSnapshot(interaction);
              if (!snapshot) continue;
              if (seen.has(snapshot.id)) continue;
              seen.add(snapshot.id);
              const record = await ensureExplanation(snapshot);
              items.push(record);
            }
          } catch {
            // Thread may not exist or have no interactions; ignore.
          }
        }),
      );

      return { items };
    },

    async explainInline({
      threadId,
      kind,
      command,
      title,
      detail,
      forceRefresh,
    }) {
      const id = buildSyntheticId(threadId, kind, command, title, detail);
      const snapshot: ApprovalSnapshot = {
        id,
        threadId,
        kind,
        command,
        cwd: null,
        reason: title,
        toolName: kind === "tool_use" ? title : null,
        title,
        detail,
        writeScope: kind === "file_change" ? detail : null,
        readPaths: [],
        writePaths: [],
        networkEnabled: false,
        sessionGrantSummary: null,
      };
      const item = await ensureExplanation(snapshot, { forceRefresh });
      return { item };
    },

    async refresh({ id }) {
      const entry = cache.get(id);
      if (!entry) return { item: null };
      const cfg = await readConfig();
      if (cfg.aiEnrichment) {
        triggerAiEnrichment(entry.snapshot, cfg.aiProvider, true);
      }
      return { item: cache.get(id)?.record ?? null };
    },

    getById({ id }) {
      return { item: cache.get(id)?.record ?? null };
    },
  });
}
