// What SkillSpector says about one skill, reduced to what people act on.
// The scanned skill wrote parts of this text, so it is only ever shown as text.
import { z } from "zod";

export const findingSchema = z.object({
  severity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]),
  rule: z.string(),
  category: z.string(),
  title: z.string(),
  explanation: z.string(),
  /** The words or code that triggered it. */
  match: z.string(),
  file: z.string(),
  line: z.number().nullable(),
});
export type Finding = z.infer<typeof findingSchema>;

export const reportSchema = z.object({
  /** safe: nothing serious; caution: look first; danger: advises against it. */
  verdict: z.enum(["safe", "caution", "danger"]),
  score: z.number(),
  /** False when the scanner could not read or follow everything. */
  complete: z.boolean(),
  /** Worst first; at most MAX_FINDINGS of `total`. */
  findings: z.array(findingSchema),
  total: z.number(),
  engine: z.string(),
  scannedAt: z.number(),
});
export type Report = z.infer<typeof reportSchema>;

const MAX_FINDINGS = 60;
const RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

const text = z.string().nullish().transform((value) => (value ?? "").trim());
const rawSchema = z.object({
  execution_successful: z.literal(true),
  risk_assessment: z.object({
    score: z.number(),
    recommendation: z.string(),
  }),
  analysis_completeness: z.object({ is_complete: z.boolean() }),
  issues: z.array(
    z.object({
      id: text,
      category: text,
      pattern: text,
      severity: z.string(),
      explanation: text,
      finding: text,
      location: z
        .object({ file: text, start_line: z.number().nullish() })
        .nullish(),
    }),
  ),
});

const cut = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max)}…` : value;

/** Throws when the output is not a finished report: no report is not "safe". */
export function parseReport(output: string, engine: string): Report {
  let json: unknown;
  try {
    json = JSON.parse(output);
  } catch {
    throw new Error("SkillSpector did not return a report.");
  }
  const parsed = rawSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error("SkillSpector did not finish the scan, or its report has changed.");
  }
  const { risk_assessment: risk, analysis_completeness, issues } = parsed.data;
  const findings = issues
    .map((issue): Finding => {
      const severity = findingSchema.shape.severity.safeParse(issue.severity);
      return {
        // An unknown level is treated as a serious one.
        severity: severity.success ? severity.data : "HIGH",
        rule: issue.id,
        category: issue.category,
        title: issue.pattern || issue.category || issue.id,
        explanation: cut(issue.explanation, 600),
        match: cut(issue.finding, 300),
        file: issue.location?.file ?? "",
        line: issue.location?.start_line ?? null,
      };
    })
    .sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const serious = findings.some((item) => RANK[item.severity] <= RANK.HIGH);
  const verdict =
    risk.recommendation === "DO_NOT_INSTALL"
      ? "danger"
      : risk.recommendation === "SAFE" && !serious
        ? "safe"
        : "caution";
  return {
    verdict,
    score: risk.score,
    complete: analysis_completeness.is_complete,
    findings: findings.slice(0, MAX_FINDINGS),
    total: findings.length,
    engine,
    scannedAt: Date.now(),
  };
}
