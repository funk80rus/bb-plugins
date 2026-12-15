import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const MAX_THREADS = 25;
const BATCH_SIZE = 10;

const phaseTotalsSchema = z.object({
  waiting: z.number().nonnegative(),
  startup: z.number().nonnegative(),
  compaction: z.number().nonnegative(),
  tools: z.number().nonnegative(),
  subagents: z.number().nonnegative(),
  writing: z.number().nonnegative(),
  thinking: z.number().nonnegative(),
  model: z.number().nonnegative(),
});

const threadTotalsRowSchema = z.object({
  threadId: z.string(),
  error: z.string().nullable(),
  turns: z.number().int().nonnegative(),
  activeMs: z.number().nonnegative(),
  phases: phaseTotalsSchema,
  toolCalls: z.number().int().nonnegative(),
  subagents: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
  longestTurnMs: z.number().nonnegative(),
  runningSince: z.number().nullable(),
  lastTurnAt: z.number().nullable(),
});

const threadTotalsResponseSchema = z.object({
  generatedAt: z.number(),
  rows: z.array(threadTotalsRowSchema),
});

export const tracesSummarySchema = z.object({
  available: z.boolean(),
  threads: z.number().int().nonnegative(),
  activeMs: z.number().nonnegative(),
  turns: z.number().int().nonnegative(),
  toolCalls: z.number().int().nonnegative(),
  subagents: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
  phases: phaseTotalsSchema,
});
export type TracesSummary = z.infer<typeof tracesSummarySchema>;

function emptyPhases() {
  return {
    waiting: 0,
    startup: 0,
    compaction: 0,
    tools: 0,
    subagents: 0,
    writing: 0,
    thinking: 0,
    model: 0,
  };
}

export async function readTracesSummary(
  bb: BbPluginApi,
): Promise<TracesSummary> {
  const empty: TracesSummary = {
    available: false,
    threads: 0,
    activeMs: 0,
    turns: 0,
    toolCalls: 0,
    subagents: 0,
    errors: 0,
    phases: emptyPhases(),
  };

  try {
    const { plugins } = await bb.sdk.plugins.list();
    const tracesPlugin = plugins.find(
      (p) => p.id === "agent-traces" && p.enabled && p.status === "running",
    );
    if (!tracesPlugin) return empty;

    const listed = await bb.sdk.threads.list({
      includeHidden: false,
      limit: MAX_THREADS,
    });
    if (listed.length === 0) {
      return { ...empty, available: true };
    }

    const sorted = [...listed]
      .sort(
        (a, b) =>
          Math.max(b.updatedAt, b.latestAttentionAt) -
          Math.max(a.updatedAt, a.latestAttentionAt),
      )
      .slice(0, MAX_THREADS);

    const rows: z.infer<typeof threadTotalsRowSchema>[] = [];
    for (let i = 0; i < sorted.length; i += BATCH_SIZE) {
      const batch = sorted.slice(i, i + BATCH_SIZE);
      const response = await bb.sdk.plugins.callRpc({
        pluginId: "agent-traces",
        method: "threadTotals",
        input: {
          threads: batch.map((t) => ({
            threadId: t.id,
            version: `${t.updatedAt}:${t.status}`,
          })),
        },
        outputSchema: threadTotalsResponseSchema,
      });
      rows.push(...response.rows);
    }

    const phases = emptyPhases();
    let activeMs = 0;
    let turns = 0;
    let toolCalls = 0;
    let subagents = 0;
    let errors = 0;
    let countedThreads = 0;

    for (const row of rows) {
      if (row.error !== null) continue;
      countedThreads += 1;
      activeMs += row.activeMs;
      turns += row.turns;
      toolCalls += row.toolCalls;
      subagents += row.subagents;
      errors += row.errors;
      phases.waiting += row.phases.waiting;
      phases.startup += row.phases.startup;
      phases.compaction += row.phases.compaction;
      phases.tools += row.phases.tools;
      phases.subagents += row.phases.subagents;
      phases.writing += row.phases.writing;
      phases.thinking += row.phases.thinking;
      phases.model += row.phases.model;
    }

    return {
      available: true,
      threads: countedThreads,
      activeMs,
      turns,
      toolCalls,
      subagents,
      errors,
      phases,
    };
  } catch {
    return empty;
  }
}
