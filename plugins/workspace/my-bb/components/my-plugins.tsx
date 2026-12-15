import { useCallback } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  AskAgent,
  List,
  PluginIcon,
  Status,
  Switch,
  useAction,
  useLoad,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

// Turning this plugin off or reloading it from its own page would remove the page.
const SELF = "my-bb";

/** Plugins written here are installed from a folder, not from a store or git. */
const LOCAL = "path:";

export function MyPlugins() {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const { busy, run } = useAction();
  const { data, error, reload } = useLoad(
    useCallback(async () => (await sdk.plugins.list()).plugins, [sdk]),
  );
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading plugins…
      </Status>
    );
  }
  const mine = data
    .filter((plugin) => plugin.source.startsWith(LOCAL))
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Plugins made for this bb, installed from their own folders.
        </p>
        <AskAgent
          label="New plugin"
          prompt={
            "Create a bb plugin for me in ~/.agents/bb-plugins and install it. When it works, log it with `bb my-bb log`.\n\nIt should: "
          }
        />
      </div>
      {mine.length === 0 ? (
        <Status>No plugins of your own yet.</Status>
      ) : (
        <List>
          {mine.map((plugin) => {
            const name = plugin.name ?? plugin.id;
            const folder = plugin.source
              .slice(LOCAL.length)
              .replace(/^\/(Users|home)\/[^/]+/, "~");
            return (
              <li key={plugin.id} className="flex items-center gap-3 px-4 py-3">
                <PluginIcon
                  icon={plugin.icon}
                  imageUrl={plugin.logoUrl}
                  shapeUrl={plugin.iconUrl}
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "text-sm",
                      !plugin.enabled && "text-muted-foreground",
                    )}
                  >
                    {name}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {plugin.version}
                    </span>
                    {plugin.enabled && plugin.status !== "running" ? (
                      <span className="ml-2 text-xs text-destructive">
                        {plugin.statusDetail ?? plugin.status}
                      </span>
                    ) : null}
                  </p>
                  {plugin.description ? (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {plugin.description}
                    </p>
                  ) : null}
                  <p className="mt-0.5 truncate text-xs text-muted-foreground/70" title={folder}>
                    {folder}
                  </p>
                </div>
                {plugin.id === SELF ? null : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy !== null || !plugin.enabled}
                    aria-label={`Reload ${name}`}
                    onClick={() =>
                      void run(plugin.id, `Could not reload ${name}`, async () => {
                        try {
                          await sdk.plugins.reload({ pluginId: plugin.id });
                          toast.success(`${name} reloaded`);
                        } finally {
                          await reload();
                        }
                      })
                    }
                  >
                    Reload
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  aria-label={`Manage ${name}`}
                  onClick={() => navigate.experimental_toPluginManagement(plugin.id)}
                >
                  <Icon name="Settings" className="size-4" />
                </Button>
                {plugin.id === SELF ? null : (
                  <Switch
                    checked={plugin.enabled}
                    disabled={busy !== null}
                    label={`Enable ${name}`}
                    onChange={(enabled) =>
                      void run(
                        plugin.id,
                        `Could not turn ${name} ${enabled ? "on" : "off"}`,
                        async () => {
                          const target = { pluginId: plugin.id };
                          try {
                            await (enabled
                              ? sdk.plugins.enable(target)
                              : sdk.plugins.disable(target));
                          } finally {
                            await reload();
                          }
                        },
                      )
                    }
                  />
                )}
              </li>
            );
          })}
        </List>
      )}
    </div>
  );
}
