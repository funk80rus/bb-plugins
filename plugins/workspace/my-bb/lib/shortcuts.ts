import type { ExperimentalSettingsSection } from "@get-bb/plugin-sdk/app";
import type { SectionPath } from "@/components/sections";
import type { OverviewShortcut } from "../server";

export interface ShortcutTargetMeta {
  key: string;
  shortcut: OverviewShortcut;
  label: string;
  subtitle: string;
  category: "My BB" | "BB Settings" | "Plugins";
  icon: string;
}

export const MY_BB_SHORTCUT_TARGETS: readonly {
  path: SectionPath;
  label: string;
  subtitle: string;
  icon: string;
}[] = [
  {
    path: "plugins/installed",
    label: "Installed plugins",
    subtitle: "My BB · Plugins",
    icon: "Plug02",
  },
  {
    path: "plugins/mine",
    label: "My plugins",
    subtitle: "My BB · Local plugins",
    icon: "Plug02",
  },
  {
    path: "plugins/browse",
    label: "Browse plugins",
    subtitle: "My BB · Plugins",
    icon: "Search",
  },
  {
    path: "skills/mine",
    label: "My skills",
    subtitle: "My BB · Skills",
    icon: "Zap",
  },
  {
    path: "skills/browse",
    label: "Browse skills",
    subtitle: "My BB · Skills",
    icon: "Search",
  },
  {
    path: "agents",
    label: "Agents",
    subtitle: "My BB · Roles & teams",
    icon: "Bot",
  },
  {
    path: "providers",
    label: "Providers",
    subtitle: "My BB · Agents · Context windows",
    icon: "SlidersHorizontal",
  },
  {
    path: "mcp",
    label: "MCP",
    subtitle: "My BB · Connections",
    icon: "Cloud",
  },
  {
    path: "local-models",
    label: "Local models",
    subtitle: "My BB · Models on disk",
    icon: "Laptop",
  },
  {
    path: "automations",
    label: "Automations",
    subtitle: "My BB · Schedules",
    icon: "Repeat",
  },
  {
    path: "interface/general",
    label: "Interface · General",
    subtitle: "My BB · Switches",
    icon: "Palette",
  },
  {
    path: "interface/plugins",
    label: "Interface · Plugins",
    subtitle: "My BB · Plugin tweaks",
    icon: "Layers",
  },
];

export const BB_SETTINGS_SHORTCUT_TARGETS: readonly {
  section: ExperimentalSettingsSection;
  label: string;
  subtitle: string;
  icon: string;
}[] = [
  {
    section: "providers",
    label: "Providers (Settings)",
    subtitle: "Settings · Agents & models",
    icon: "Settings",
  },
  {
    section: "appearance",
    label: "Appearance",
    subtitle: "Settings · Theme & layout",
    icon: "Palette",
  },
  {
    section: "keyboard",
    label: "Keyboard",
    subtitle: "Settings · Shortcuts",
    icon: "Keyboard",
  },
  {
    section: "general",
    label: "General",
    subtitle: "Settings · App preferences",
    icon: "Settings",
  },
  {
    section: "ai-services",
    label: "AI Services",
    subtitle: "Settings · Helper models",
    icon: "Bot",
  },
  {
    section: "machines",
    label: "Machines",
    subtitle: "Settings · Hosts",
    icon: "Laptop",
  },
  {
    section: "projects",
    label: "Projects",
    subtitle: "Settings · Workspaces",
    icon: "Folder",
  },
  {
    section: "files",
    label: "Files",
    subtitle: "Settings · Openers & editors",
    icon: "FileText",
  },
  {
    section: "environment-variables",
    label: "Environment variables",
    subtitle: "Settings · Shell env",
    icon: "Terminal",
  },
  {
    section: "browser",
    label: "Browser",
    subtitle: "Settings · Built-in browser",
    icon: "Globe",
  },
  {
    section: "plugins",
    label: "Plugins (Settings)",
    subtitle: "Settings · Manage plugins",
    icon: "Plug02",
  },
  {
    section: "marketplaces",
    label: "Marketplaces",
    subtitle: "Settings · Plugin sources",
    icon: "Globe",
  },
  {
    section: "archived",
    label: "Archived",
    subtitle: "Settings · Old threads",
    icon: "Archive",
  },
  {
    section: "mobile",
    label: "Mobile",
    subtitle: "Settings · Remote & app",
    icon: "Smartphone",
  },
  {
    section: "devices",
    label: "Devices",
    subtitle: "Settings · Signed-in devices",
    icon: "Monitor",
  },
  {
    section: "experiments",
    label: "Experiments",
    subtitle: "Settings · Feature flags",
    icon: "Zap",
  },
  {
    section: "updates",
    label: "Updates",
    subtitle: "Settings · App & CLIs",
    icon: "Download",
  },
];

export function shortcutKey(shortcut: OverviewShortcut): string {
  if (shortcut.kind === "my-bb") return `my-bb:${shortcut.path}`;
  if (shortcut.kind === "settings") return `settings:${shortcut.section}`;
  return `plugin:${shortcut.pluginId}`;
}

export function isKnownSettingsSection(
  value: string,
): value is ExperimentalSettingsSection {
  return BB_SETTINGS_SHORTCUT_TARGETS.some((item) => item.section === value);
}
