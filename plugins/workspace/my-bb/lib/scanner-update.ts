// The SkillSpector plugin wraps a scanner with releases of its own. Its updates
// show next to plugin updates, though bb does not know about them.
import type { useSdk } from "@get-bb/plugin-sdk/app";
import { SCANNER, scannerStatusSchema } from "@/lib/skill-scan";

type Sdk = ReturnType<typeof useSdk>;

const call = (sdk: Sdk, method: string) =>
  sdk.plugins.callRpc({
    pluginId: SCANNER,
    method,
    input: null,
    outputSchema: scannerStatusSchema,
  });

/** The version to update to, or null. */
export async function scannerUpdate(
  sdk: Sdk,
  plugins: { id: string; enabled: boolean }[],
): Promise<string | null> {
  if (!plugins.some((item) => item.id === SCANNER && item.enabled)) return null;
  const status = await call(sdk, "status").catch(() => null);
  return status?.updateAvailable ? (status.latest?.version ?? null) : null;
}

/** Resolves when the new version runs. */
export async function updateScanner(sdk: Sdk): Promise<void> {
  let status = await call(sdk, "install");
  while (status.working !== null) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    status = await call(sdk, "status");
  }
  if (status.error !== null) throw new Error(status.error);
}
