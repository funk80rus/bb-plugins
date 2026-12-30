import { useCallback, useEffect } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import { Agents } from "@/components/agents";
import { Automations } from "@/components/automations";
import { BrowsePlugins } from "@/components/browse-plugins";
import { BrowseSkills } from "@/components/browse-skills";
import { InstalledPlugins } from "@/components/installed-plugins";
import { PluginChanges } from "@/components/interface-changes";
import { InterfaceTab } from "@/components/interface-tab";
import { LocalModels } from "@/components/local-models";
import { McpConnections } from "@/components/mcp-connections";
import { MyPlugins } from "@/components/my-plugins";
import { MySkills } from "@/components/my-skills";
import { OverviewTab } from "@/components/overview-tab";
import { Providers } from "@/components/providers";
import { Subagents } from "@/components/subagents";
import {
  currentSection,
  rememberSection,
  useOpenSection,
} from "@/components/sections";
import { Status, useLoad } from "@/components/shared";
import { cn } from "@/lib/utils";

export function MyBbPage({ subPath }: { subPath: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const open = useOpenSection();
  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("state"), [rpc]),
  );
  useRealtime("changed", () => void reload());
  const active = currentSection(subPath).path;
  useEffect(() => rememberSection(active), [active]);
  const saveNote = async (key: string, text: string) => {
    await rpc.call("set_note", { key, text });
    await reload();
  };
  const content = () => {
    if (active === "plugins/browse") return <BrowsePlugins />;
    if (active === "plugins/mine") return <MyPlugins />;
    if (active === "skills/browse") return <BrowseSkills />;
    if (active === "agents") return <Agents />;
    if (active === "agents/subagents") return <Subagents />;
    if (active === "mcp") return <McpConnections />;
    if (active === "local-models") return <LocalModels />;
    if (active === "automations") return <Automations />;
    if (active === "providers") return <Providers />;
    if (active === "interface/general") return <InterfaceTab />;
    if (active === "interface/plugins") return <PluginChanges />;
    if (data === null) {
      return (
        <Status error={error} onRetry={() => void reload()}>
          Loading your setup…
        </Status>
      );
    }
    if (active === "plugins/installed") {
      return <InstalledPlugins notes={data.notes} saveNote={saveNote} />;
    }
    if (active === "skills/mine") {
      return <MySkills />;
    }
    return (
      <OverviewTab
        changes={data.changes}
        shortcuts={data.shortcuts}
        reload={reload}
        open={open}
      />
    );
  };
  return (
    <div key={active} className="h-full min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          "mx-auto box-border w-full px-4 pb-[calc(var(--ms-tabbar-clearance,0px)+env(safe-area-inset-bottom,0px)+2rem)] pt-4 md:px-5 md:pb-6",
          active === "overview" ||
            active.startsWith("agents") ||
            active === "plugins/mine" ||
            active === "mcp" ||
            active === "local-models" ||
            active === "automations" ||
            active.startsWith("interface/")
            ? "max-w-3xl"
            : active === "providers"
              ? "max-w-2xl"
              : "max-w-6xl",
        )}
      >
        {content()}
      </div>
    </div>
  );
}
