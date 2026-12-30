import { useCallback, useEffect, type ReactNode } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { BbLogo } from "@/components/bb-logo";
import { useLoad } from "@/components/shared";
import { PLUGINS_CHANGED, subagentModelsOn } from "@/lib/subagent-models";
import { cn } from "@/lib/utils";

export type SectionPath =
  | "overview"
  | "plugins/browse"
  | "plugins/installed"
  | "plugins/mine"
  | "skills/browse"
  | "skills/mine"
  | "agents"
  | "agents/subagents"
  | "mcp"
  | "local-models"
  | "automations"
  | "providers"
  | "interface/general"
  | "interface/plugins";

interface Item {
  path: SectionPath;
  label: string;
}

/** One icon per page, shared by the sidebar and Quick access. */
export const SECTION_ICONS: Record<SectionPath, string> = {
  overview: "AppWindow",
  "plugins/mine": "Plug02",
  "plugins/installed": "Plug02",
  "plugins/browse": "Search",
  "skills/mine": "Zap",
  "skills/browse": "Search",
  agents: "Bot",
  "agents/subagents": "Bot",
  providers: "SlidersHorizontal",
  mcp: "Cloud",
  "local-models": "Laptop",
  automations: "Repeat",
  "interface/general": "Palette",
  "interface/plugins": "Layers",
};

/** A section is either one page or a heading over its pages. */
const GROUPS: { title: string; icon: string; items: Item[] | SectionPath }[] = [
  { title: "Overview", icon: SECTION_ICONS.overview, items: "overview" },
  {
    title: "Plugins",
    icon: "Plug02",
    items: [
      { path: "plugins/mine", label: "My plugins" },
      { path: "plugins/installed", label: "Installed plugins" },
      { path: "plugins/browse", label: "Browse plugins" },
    ],
  },
  {
    title: "Skills",
    icon: "Zap",
    items: [
      { path: "skills/mine", label: "My skills" },
      { path: "skills/browse", label: "Browse skills" },
    ],
  },
  {
    title: "Agents",
    icon: SECTION_ICONS.agents,
    items: [
      { path: "agents", label: "Roles & teams" },
      { path: "agents/subagents", label: "Subagents" },
      { path: "providers", label: "Providers" },
    ],
  },
  { title: "MCP", icon: SECTION_ICONS.mcp, items: "mcp" },
  {
    title: "Local models",
    icon: SECTION_ICONS["local-models"],
    items: "local-models",
  },
  { title: "Automations", icon: SECTION_ICONS.automations, items: "automations" },
  {
    title: "Interface",
    icon: "Palette",
    items: [
      { path: "interface/general", label: "General" },
      { path: "interface/plugins", label: "Plugins" },
    ],
  },
];
const ITEMS: Item[] = GROUPS.flatMap((group) =>
  typeof group.items === "string"
    ? [{ path: group.items, label: group.title }]
    : group.items,
);
const itemAt = (path: SectionPath) => ITEMS.find((item) => item.path === path)!;

const LAST_SECTION = "my-bb:last-section";

/** Call with each section the user opens; a later visit starts there. */
export function rememberSection(path: SectionPath): void {
  try {
    localStorage.setItem(LAST_SECTION, path);
  } catch {
    // Without storage My BB starts with Overview.
  }
}

function lastSection(): string | null {
  try {
    return localStorage.getItem(LAST_SECTION);
  } catch {
    return null;
  }
}

/** bb's own My BB button opens the page with an empty path. */
export function currentSection(subPath: string) {
  if (subPath === "") subPath = lastSection() ?? "";
  // Links from the first version of the page.
  if (subPath === "plugins") return itemAt("plugins/installed");
  if (subPath === "skills") return itemAt("skills/mine");
  if (subPath === "interface") return itemAt("interface/general");
  return ITEMS.find((item) => item.path === subPath) ?? ITEMS[0]!;
}

export function useOpenSection() {
  const navigate = useBbNavigate();
  return (path: string) =>
    navigate.toPluginPanel("setup", { subPath: path });
}

function Row({
  active,
  onClick,
  className,
  children,
}: {
  active: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "flex h-[var(--bb-sidebar-row-height)] w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring max-md:pointer-coarse:h-[var(--bb-sidebar-row-height-coarse)]",
        active && "bg-sidebar-accent",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Replaces the thread list while My BB is open, as Settings does. */
export function SectionSidebar({ subPath }: { subPath: string }) {
  const open = useOpenSection();
  const active = currentSection(subPath).path;
  const sdk = useSdk();
  const { data: subagents, reload } = useLoad(
    useCallback(() => subagentModelsOn(sdk), [sdk]),
  );
  useEffect(() => {
    const check = () => void reload();
    window.addEventListener(PLUGINS_CHANGED, check);
    return () => window.removeEventListener(PLUGINS_CHANGED, check);
  }, [reload]);
  return (
    <nav aria-label="My BB" className="h-full overflow-y-auto px-2 pb-2.5">
      {GROUPS.map(({ title, icon, items }) => {
        const pages =
          typeof items === "string"
            ? []
            : items.filter(
                ({ path }) => path !== "agents/subagents" || subagents === true,
              );
        const first = typeof items === "string" ? items : items[0]!.path;
        return (
          <div key={title} className="mt-1 space-y-0.5">
            <Row
              active={items === active}
              onClick={() => open(first)}
              className="font-semibold"
            >
              <Icon name={icon} className="size-4 shrink-0" />
              <span className="truncate">{title}</span>
            </Row>
            {pages.map((item) => (
              <Row
                key={item.path}
                active={item.path === active}
                onClick={() => open(item.path)}
                className="pl-8"
              >
                <span className="truncate">{item.label}</span>
              </Row>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

export function SectionTitle({ subPath }: { subPath: string }) {
  const section = currentSection(subPath);
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
      <BbLogo className="size-4 shrink-0" />
      <span className="truncate">My BB / {section.label}</span>
    </span>
  );
}
