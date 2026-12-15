// Runs chosen automations once after bb was updated. An update always restarts
// bb, which loads this plugin, so the version is compared on load, never polled.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const automationSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  enabled: z.boolean().optional(),
});
type Automation = z.infer<typeof automationSchema>;

export function createAfterUpdate(bb: BbPluginApi) {
  const readIds = async () =>
    (await bb.storage.kv.get<string[]>("afterUpdate")) ?? [];

  async function automations(): Promise<Automation[]> {
    const { automations } = await bb.sdk.plugins.callRpc({
      pluginId: "automations",
      method: "automations_overview",
      input: null,
      outputSchema: z.object({
        automations: z.array(z.object({ automation: automationSchema })),
      }),
    });
    return automations.map((entry) => entry.automation);
  }

  /** False when there is no such automation. */
  async function set(id: string, on: boolean): Promise<boolean> {
    const ids = (await readIds()).filter((other) => other !== id);
    if (on) {
      if (!(await automations()).some((item) => item.id === id)) return false;
      ids.push(id);
    }
    await bb.storage.kv.set("afterUpdate", ids);
    return true;
  }

  async function runIfUpdated(): Promise<void> {
    const { currentVersion } = await bb.sdk.system.version();
    const seen = await bb.storage.kv.get<string>("bbVersion");
    if (seen === currentVersion) return;
    const ids = await readIds();
    if (seen !== undefined && ids.length > 0) {
      for (const { id, projectId, enabled } of await automations()) {
        if (!ids.includes(id) || enabled !== true) continue;
        await bb.sdk.plugins.callRpc({
          pluginId: "automations",
          method: "automations_run",
          // Repeated after a crash, the same key does not start a second run.
          input: {
            projectId,
            automationId: id,
            idempotencyKey: `bb-${seen}-${currentVersion}`,
          },
          outputSchema: z.unknown(),
        });
        bb.log.info(`bb ${seen} → ${currentVersion}: started ${id}`);
      }
    }
    await bb.storage.kv.set("bbVersion", currentVersion);
  }

  bb.background.service("after-update", {
    // A throw, such as Automations not being loaded yet, makes bb retry.
    async start(signal) {
      await runIfUpdated();
      await new Promise<void>((resolve) => {
        if (signal.aborted) resolve();
        else signal.addEventListener("abort", () => resolve(), { once: true });
      });
    },
  });

  return { readIds, set };
}
