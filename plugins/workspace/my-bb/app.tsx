import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { BbLogo } from "@/components/bb-logo";
import { CodexResetInUsageCard } from "@/components/codex-reset";
import { ContextDetailsOpen } from "@/components/context-details";
import { ActiveStyles } from "@/components/interface-changes";
import {
  FOOTER_LABEL,
  McpUpdatesCard,
  McpUpdatesInBbCard,
} from "@/components/mcp-updates";
import { MyBbPage } from "@/components/my-bb-page";
import { UpdateCardHover } from "@/components/update-card-hover";
import { SectionSidebar, SectionTitle } from "@/components/sections";
import { SteadyModelList } from "@/components/steady-model-list";

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: "my-bb-logo", component: BbLogo });
  app.slots.experimental_appOverlay({
    id: "styles",
    component: ActiveStyles,
  });
  app.experimental_sidebarFooter.register({
    id: "mcp-updates",
    label: FOOTER_LABEL,
    icon: "Download",
    kind: "disclosure",
    component: McpUpdatesCard,
  });
  app.slots.experimental_appOverlay({
    id: "update-card-hover",
    component: UpdateCardHover,
  });
  app.slots.experimental_appOverlay({
    id: "mcp-updates",
    component: McpUpdatesInBbCard,
  });
  app.slots.experimental_appOverlay({
    id: "codex-reset",
    component: CodexResetInUsageCard,
  });
  app.slots.experimental_appOverlay({
    id: "context-details",
    component: ContextDetailsOpen,
  });
  app.slots.experimental_appOverlay({
    id: "steady-model-list",
    component: SteadyModelList,
  });
  app.slots.navPanel({
    id: "setup",
    title: "My BB",
    icon: "my-bb-logo",
    path: "setup",
    component: MyBbPage,
    experimental_sidebar: SectionSidebar,
    experimental_headerTitle: SectionTitle,
  });
});
