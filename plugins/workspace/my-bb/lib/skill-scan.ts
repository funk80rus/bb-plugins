// Security checks by the SkillSpector plugin. My BB works without it: when the
// plugin is off or removed, `scannerOn` is false and nothing about checks shows.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const SCANNER = "skill-spector";

export const scanReportSchema = z.object({
  verdict: z.enum(["safe", "caution", "danger"]),
  score: z.number(),
  complete: z.boolean(),
  findings: z.array(
    z.object({
      severity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]),
      title: z.string(),
      explanation: z.string(),
      match: z.string(),
      file: z.string(),
      line: z.number().nullable(),
    }),
  ),
  total: z.number(),
  engine: z.string(),
});
export type ScanReport = z.infer<typeof scanReportSchema>;

export const scannerStatusSchema = z.object({
  engine: z.object({ version: z.string() }).nullable(),
  latest: z.object({ version: z.string() }).nullable(),
  updateAvailable: z.boolean(),
  working: z.string().nullable(),
  error: z.string().nullable(),
});

export function createSkillScan(bb: BbPluginApi) {
  return {
    async scannerOn(): Promise<boolean> {
      const { plugins } = await bb.sdk.plugins.list();
      return plugins.some((plugin) => plugin.id === SCANNER && plugin.enabled);
    },
    scan: (folder: string): Promise<ScanReport> =>
      bb.sdk.plugins.callRpc({
        pluginId: SCANNER,
        method: "scan",
        input: { path: folder },
        outputSchema: scanReportSchema,
      }),
  };
}
