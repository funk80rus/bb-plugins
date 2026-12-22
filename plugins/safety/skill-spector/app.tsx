import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { SettingsSection } from "@/components/settings";

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "scanner",
    title: "Scanner",
    component: SettingsSection,
  });
});
