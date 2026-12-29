// Mobile Shell's server part: independent boolean switches, read by the
// frontend, and the favorites RPC for the phone model picker.
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const FAVORITES_PLUGIN = "model-favorites";

const pickerFavoriteSchema = z.object({
  providerId: z.string(),
  providerName: z.string(),
  model: z.string(),
  modelName: z.string(),
  reasoningLevel: z.string(),
  reasoningLabel: z.string(),
});
export type PickerFavorite = z.infer<typeof pickerFavoriteSchema>;

export const rpcContract = defineRpcContract({
  favorites: {
    input: z.null(),
    output: z.object({ favorites: z.array(pickerFavoriteSchema) }),
  },
});

// The parts of Model Favorites' `catalog` output this plugin reads.
const catalogSchema = z.object({
  providers: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      models: z.array(
        z.object({
          id: z.string(),
          displayName: z.string(),
          reasoning: z.array(z.object({ id: z.string(), label: z.string() })),
        }),
      ),
      more: z.array(
        z.object({
          id: z.string(),
          displayName: z.string(),
          reasoning: z.array(z.object({ id: z.string(), label: z.string() })),
        }),
      ),
    }),
  ),
  favorites: z.array(
    z.object({ providerId: z.string(), model: z.string(), reasoningLevel: z.string() }),
  ),
});

export default async function plugin(bb: BbPluginApi) {
  bb.settings.define({
    bottomTabBar: {
      type: "boolean",
      label: "Bottom navigation bar on phones",
      description:
        "On screens narrower than 48rem, show a fixed iOS-style bottom tab bar for Home, Chat, My BB, Personal (when installed), and Settings (hold Settings for more destinations & footer customization).",
      default: true,
    },
    wideMobileSidebar: {
      type: "boolean",
      label: "Full-width mobile sidebar (hide left icon rail)",
      description:
        "On phones, collapse the left icon rail so the mobile sidebar drawer gives its full width to the sidebar content.",
      default: true,
    },
    compactPillComposer: {
      type: "boolean",
      label: "Compact pill composer on phones",
      description:
        "On phones, restyle the prompt composer as a compact rounded pill that expands as you type.",
      default: true,
    },
    composerSheet: {
      type: "boolean",
      label: "Composer settings bottom sheet on phones",
      description:
        "On phones, move project, workspace, branch, agent, and permission pickers behind a folder button and iOS-style bottom sheet with drag-to-dismiss.",
      default: true,
    },
    floatingMobileHeader: {
      type: "boolean",
      label: "Clean floating header on phones",
      description:
        "On phones, soften the top header with a translucent blurred backdrop and circular icon buttons.",
      default: true,
    },
    mobileGestures: {
      type: "boolean",
      label: "Swipe gestures & sidebar depth on phones",
      description:
        "On phones, add subtle edge depth to the open sidebar drawer and drag-to-dismiss on the quick-navigation sheet without interfering with BB's native swipe gestures.",
      default: true,
    },
    mobileMotion: {
      type: "boolean",
      label: "Smooth transitions, popovers & tactile press on phones",
      description:
        "On phones, animate popovers and menus cleanly and add subtle touch press feedback without shaking route content.",
      default: true,
    },
    threadMenuCompletion: {
      type: "boolean",
      label: "Completion labels in thread menu on phones",
      description:
        "On phones, show Mark as done and Restore to Focus in the open thread's header menu (⋯) while preserving BB's native archive handlers.",
      default: false,
    },
    pickerFavorites: {
      type: "boolean",
      label: "Favorites tab in the phone model picker",
      description:
        "On phones, add a star tab to the model picker with the models starred in the Model Favorites plugin, across all providers. One tap sets provider, model and reasoning.",
      default: false,
    },
  });

  bb.rpc.register(rpcContract, {
    async favorites() {
      let catalog: z.infer<typeof catalogSchema>;
      try {
        catalog = await bb.sdk.plugins.callRpc({
          pluginId: FAVORITES_PLUGIN,
          method: "catalog",
          input: null,
          outputSchema: catalogSchema,
        });
      } catch {
        return { favorites: [] }; // Model Favorites is not installed or is off.
      }
      const favorites: PickerFavorite[] = [];
      for (const favorite of catalog.favorites) {
        const provider = catalog.providers.find((p) => p.id === favorite.providerId);
        if (!provider) continue;
        const model = [...provider.models, ...provider.more].find((m) => m.id === favorite.model);
        if (!model) continue;
        const reasoning = model.reasoning.find((r) => r.id === favorite.reasoningLevel);
        favorites.push({
          providerId: provider.id,
          providerName: provider.displayName,
          model: model.id,
          modelName: model.displayName,
          reasoningLevel: reasoning?.id ?? "",
          reasoningLabel: reasoning?.label ?? "",
        });
      }
      return { favorites };
    },
  });
}
