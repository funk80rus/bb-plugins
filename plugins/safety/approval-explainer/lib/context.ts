import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { ThreadContextSnapshot } from "./types";
import { redactSecrets } from "./analyzer";

function clip(text: string, maxLen: number): string {
  const normalized = redactSecrets(text).replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1)}…`;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function readString(obj: Record<string, unknown> | null, key: string): string | null {
  if (!obj) return null;
  const val = obj[key];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
}

function extractTextFromRow(row: Record<string, unknown>): string | null {
  const direct = readString(row, "text") ?? readString(row, "detail") ?? readString(row, "command");
  if (direct) return direct;
  const content = row.content;
  if (typeof content === "string" && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      const rec = asRecord(part);
      const t = readString(rec, "text");
      if (t) parts.push(t);
    }
    if (parts.length > 0) return parts.join(" ");
  }
  return null;
}

function walkRows(
  rows: unknown[],
  out: {
    userMessages: string[];
    agentNotes: string[];
    recentSteps: string[];
  },
): void {
  for (const item of rows) {
    const rec = asRecord(item);
    if (!rec) continue;
    const kind = readString(rec, "kind");
    if (kind === "conversation") {
      const role = readString(rec, "role");
      const text = extractTextFromRow(rec);
      if (text) {
        if (role === "user") out.userMessages.push(text);
        else if (role === "assistant") out.agentNotes.push(text);
      }
    } else if (kind === "turn") {
      const children = rec.children;
      if (Array.isArray(children)) walkRows(children, out);
    } else if (kind === "bundle-summary" || kind === "step-summary") {
      const children = rec.children;
      if (Array.isArray(children)) walkRows(children, out);
    } else if (kind === "system") {
      const detail = readString(rec, "detail");
      if (detail) out.agentNotes.push(detail);
    } else if (kind === "work") {
      const workKind = readString(rec, "workKind");
      const label =
        readString(rec, "command") ??
        readString(asRecord(rec.presentation), "title") ??
        readString(rec, "toolName") ??
        workKind;
      if (label) {
        out.recentSteps.push(clip(label, 90));
      }
    }
  }
}

export async function readThreadContext(
  bb: BbPluginApi,
  threadId: string | null,
): Promise<ThreadContextSnapshot | null> {
  if (!threadId) return null;

  let threadTitle: string | null = null;
  let lastUserPrompt: string | null = null;
  let lastAgentThought: string | null = null;
  let recentSteps: string[] = [];

  try {
    const thread = await bb.sdk.threads.get({ threadId });
    threadTitle = thread.title ?? thread.titleFallback ?? null;
  } catch {
    // Thread might not be readable yet; continue with whatever else we can get.
  }

  try {
    const timeline = await bb.sdk.threads.timeline({ threadId });
    const rows = Array.isArray((timeline as { rows?: unknown[] }).rows)
      ? (timeline as { rows: unknown[] }).rows
      : [];
    const collected = {
      userMessages: [] as string[],
      agentNotes: [] as string[],
      recentSteps: [] as string[],
    };
    walkRows(rows, collected);

    if (collected.userMessages.length > 0) {
      lastUserPrompt = clip(collected.userMessages[collected.userMessages.length - 1]!, 450);
    }
    if (collected.agentNotes.length > 0) {
      lastAgentThought = clip(collected.agentNotes[collected.agentNotes.length - 1]!, 600);
    }
    recentSteps = collected.recentSteps.slice(-5);
  } catch {
    // Timeline fetch is best-effort.
  }

  if (!threadTitle && !lastUserPrompt && !lastAgentThought && recentSteps.length === 0) {
    return null;
  }

  return {
    threadTitle: threadTitle ? clip(threadTitle, 120) : null,
    lastUserPrompt,
    lastAgentThought,
    recentSteps,
  };
}
