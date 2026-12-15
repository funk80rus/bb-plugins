// Crossroads frontend: a sidebar page with the people you follow or build
// with, their bb plugins and a feed of what is new.
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { CrossroadsIcon } from "@/components/icons";
import { CrossroadsPage, CrossroadsTitle } from "@/components/page";
import { CrossroadsSidebar } from "@/components/sidebar";
import { PANEL, useCrossroadsBadge } from "@/lib/hooks";

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: "crossroads-icon", component: CrossroadsIcon });

  app.slots.navPanel({
    id: PANEL,
    title: "Crossroads",
    icon: "crossroads-icon",
    path: PANEL,
    component: CrossroadsPage,
    experimental_sidebar: CrossroadsSidebar,
    experimental_headerTitle: CrossroadsTitle,
    experimental_useBadge: useCrossroadsBadge,
  });
});
