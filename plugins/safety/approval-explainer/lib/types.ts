import { z } from "zod";

export const riskLevelSchema = z.enum(["low", "medium", "high"]);
export type RiskLevel = z.infer<typeof riskLevelSchema>;

export const explanationSourceSchema = z.enum(["local", "ai"]);
export type ExplanationSource = z.infer<typeof explanationSourceSchema>;

export const approvalKindSchema = z.enum([
  "command",
  "tool_use",
  "file_change",
  "permission_grant",
]);
export type ApprovalKind = z.infer<typeof approvalKindSchema>;

export const explanationRecordSchema = z.object({
  id: z.string(),
  threadId: z.string().nullable(),
  kind: approvalKindSchema,
  matchKey: z.string(),
  command: z.string().nullable(),
  title: z.string().nullable(),
  summary: z.string(),
  purpose: z.string().nullable(),
  risk: riskLevelSchema,
  riskNote: z.string().nullable(),
  tags: z.array(z.string()),
  source: explanationSourceSchema,
  loadingAi: z.boolean(),
  updatedAt: z.number(),
});

export type ExplanationRecord = z.infer<typeof explanationRecordSchema>;

export interface ApprovalSnapshot {
  id: string;
  threadId: string | null;
  kind: ApprovalKind;
  command: string | null;
  cwd: string | null;
  reason: string | null;
  toolName: string | null;
  title: string | null;
  detail: string | null;
  writeScope: string | null;
  readPaths: string[];
  writePaths: string[];
  networkEnabled: boolean;
  sessionGrantSummary: string | null;
}

export interface ThreadContextSnapshot {
  threadTitle: string | null;
  lastUserPrompt: string | null;
  lastAgentThought: string | null;
  recentSteps: string[];
}
