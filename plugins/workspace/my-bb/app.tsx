import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { BbLogo } from "@/components/bb-logo";
import { ActiveStyles } from "@/components/interface-changes";
import { MyBbPage } from "@/components/my-bb-page";
import { SectionSidebar, SectionTitle } from "@/components/sections";

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: "my-bb-logo", component: BbLogo });
  app.slots.experimental_appOverlay({
    id: "styles",
    component: ActiveStyles,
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
