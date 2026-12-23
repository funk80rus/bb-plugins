// The Subagents page edits the list of the Subagent models plugin, which does
// all the work. Without that plugin My BB shows neither the page nor its link.
import type { useSdk } from "@get-bb/plugin-sdk/app";
import { z } from "zod";

type Sdk = ReturnType<typeof useSdk>;

export const SUBAGENT_MODELS = "subagent-models";

/** Sent when a plugin is switched on or off in Installed plugins. */
export const PLUGINS_CHANGED = "my-bb:plugins-changed";

const allowedSchema = z.array(
  z.object({ providerId: z.string(), model: z.string(), name: z.string() }),
);
export type AllowedModel = z.infer<typeof allowedSchema>[number];

const catalogSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    models: z.array(z.object({ model: z.string(), name: z.string() })),
    error: z.string().nullable(),
  }),
);
export type ModelProvider = z.infer<typeof catalogSchema>[number];

export async function subagentModelsOn(sdk: Sdk): Promise<boolean> {
  const { plugins } = await sdk.plugins.list();
  return plugins.some(({ id, enabled }) => id === SUBAGENT_MODELS && enabled);
}

export const loadAllowed = (sdk: Sdk) =>
  sdk.plugins.callRpc({
    pluginId: SUBAGENT_MODELS,
    method: "allowed",
    input: null,
    outputSchema: allowedSchema,
  });

export const loadCatalog = (sdk: Sdk) =>
  sdk.plugins.callRpc({
    pluginId: SUBAGENT_MODELS,
    method: "catalog",
    input: null,
    outputSchema: catalogSchema,
  });

export const setAllowed = (sdk: Sdk, entry: AllowedModel, allowed: boolean) =>
  sdk.plugins.callRpc({
    pluginId: SUBAGENT_MODELS,
    method: "set_allowed",
    input: { ...entry, allowed },
    outputSchema: allowedSchema,
  });
