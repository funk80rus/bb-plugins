import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { FocusSidebar } from "@/components/focus-sidebar";
import { InlineUsageFooterOverlay } from "@/components/inline-usage-footer";

export default definePluginApp((app) => {
  app.slots.experimental_threadList({
    id: "workspace",
    title: "Focus Hub",
    description:
      "Organize BB threads into Focus, Projects, and History tabs with auto-archive and an inline usage bar.",
    component: FocusSidebar,
  });

  app.slots.experimental_appOverlay({
    id: "inline-usage-footer",
    component: InlineUsageFooterOverlay,
  });
});
