/**
<module id="shell.app" domain="dom.platform" layer="layer.ui" tech="tech.bb_plugin_sdk tech.react">
  <purpose>Register the experimental Personal section in bb's navigation, so disabling this one plugin removes it and nothing else.</purpose>
  <context>The section's blocks come from BLOCKS in personal-shell; this file only registers the panel, its icon, sidebar and title. Its place after My BB is set through the sidebar.pluginPanelOrder UI preference at install time.</context>
  <requirements refs="spec.personal.nav_panel spec.personal.disable"/>
  <map>
    <entry name="default" kind="func">definePluginApp registration of the Personal nav panel.</entry>
  </map>
</module>
*/
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { PersonalIcon } from "@/components/icons";
import { PersonalPage, PersonalSidebar, PersonalTitle } from "@/components/personal-shell";

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: "personal-space-icon", component: PersonalIcon });
  app.slots.navPanel({
    id: "personal",
    title: "Personal",
    icon: "personal-space-icon",
    path: "personal",
    component: PersonalPage,
    experimental_sidebar: PersonalSidebar,
    experimental_headerTitle: PersonalTitle,
  });
});
