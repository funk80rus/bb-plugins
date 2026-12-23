import { useCallback, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  AskAgent,
  Note,
  PluginIcon,
  SearchInput,
  Section,
  Status,
  Switch,
  useAction,
  useLoad,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { scannerUpdate, updateScanner } from "@/lib/scanner-update";
import { SCANNER } from "@/lib/skill-scan";
import { PLUGINS_CHANGED } from "@/lib/subagent-models";
import { isMine } from "@/lib/setup";
import { cn } from "@/lib/utils";

type Plugin = Awaited<
  ReturnType<ReturnType<typeof useSdk>["plugins"]["list"]>
>["plugins"][number];

// Turning this plugin off from its own page would remove the page.
const SELF = "my-bb";
const PROBLEMS = new Set<Plugin["status"]>([
  "needs-configuration",
  "degraded",
  "error",
  "incompatible",
  "missing",
]);

export function InstalledPlugins({
  notes,
  saveNote,
}: {
  notes: Record<string, string>;
  saveNote: (key: string, text: string) => Promise<void>;
}) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const { busy, run } = useAction();
  const [query, setQuery] = useState("");
  const { data, error, reload } = useLoad(
    useCallback(async () => (await sdk.plugins.list()).plugins, [sdk]),
  );
  const { data: scannerVersion, reload: reloadScanner } = useLoad(
    useCallback(
      async () => (data === null ? null : scannerUpdate(sdk, data)),
      [sdk, data],
    ),
  );
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading plugins…
      </Status>
    );
  }
  const needle = query.trim().toLowerCase();
  const shown = data
    .filter((plugin) =>
      `${plugin.name ?? ""} ${plugin.id} ${plugin.description ?? ""}`
        .toLowerCase()
        .includes(needle),
    )
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));
  const groups = [
    { title: "Added by you", plugins: shown.filter(isMine) },
    {
      title: "Included with bb",
      plugins: shown.filter((plugin) => !isMine(plugin)),
    },
  ];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Search plugins" value={query} onChange={setQuery} />
        <AskAgent
          label="New plugin"
          prompt={
            "Create a bb plugin for me and install it. When it works, log it with `bb my-bb log`.\n\nIt should: "
          }
        />
      </div>
      {groups.map((group) => (
        <Section key={group.title} title={`${group.title} (${group.plugins.length})`}>
          {group.plugins.length === 0 ? (
            <Status>
              {needle ? "No matching plugins." : "No plugins here yet."}
            </Status>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.plugins.map((plugin) => {
                const name = plugin.name ?? plugin.id;
                const key = `plugin:${plugin.id}`;
                return (
                  <li
                    key={plugin.id}
                    className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-3"
                  >
                    <div className="flex items-center gap-3">
                    <PluginIcon
                      icon={plugin.icon}
                      imageUrl={plugin.logoUrl}
                      shapeUrl={plugin.iconUrl}
                    />
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                        <span
                          className={cn(
                            "text-sm",
                            !plugin.enabled && "text-muted-foreground",
                          )}
                        >
                          {name}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {plugin.version}
                        </span>
                        {plugin.updateState.outcome === "update-available" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 px-2"
                            disabled={busy !== null}
                            aria-label={`Update ${name}`}
                            onClick={() =>
                              void run(
                                `update:${plugin.id}`,
                                `Could not update ${name}`,
                                async () => {
                                  const result = await sdk.plugins.applyUpdate({
                                    pluginId: plugin.id,
                                  });
                                  await reload();
                                  if (result.outcome === "rolled-back") {
                                    throw new Error(
                                      result.detail ??
                                        "bb went back to the previous version.",
                                    );
                                  }
                                  toast.success(`${name} is up to date`);
                                },
                              )
                            }
                          >
                            {busy === `update:${plugin.id}`
                              ? "Updating…"
                              : "Update"}
                          </Button>
                        ) : null}
                        {plugin.id === SCANNER && scannerVersion ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 px-2"
                            disabled={busy !== null}
                            aria-label={`Update the scanner to ${scannerVersion}`}
                            onClick={() =>
                              void run(
                                "update:scanner",
                                "Could not update the scanner",
                                async () => {
                                  await updateScanner(sdk);
                                  await reloadScanner();
                                  toast.success(
                                    `Scanner updated to ${scannerVersion}`,
                                  );
                                },
                              )
                            }
                          >
                            {busy === "update:scanner"
                              ? "Updating…"
                              : `Update to ${scannerVersion}`}
                          </Button>
                        ) : null}
                        {PROBLEMS.has(plugin.status) ? (
                          <span className="text-xs text-destructive">
                            {plugin.statusDetail ?? plugin.status}
                          </span>
                        ) : null}
                      </div>
                    {plugin.id === SELF ? null : (
                      <div className="shrink-0">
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
                                  window.dispatchEvent(new Event(PLUGINS_CHANGED));
                                  await reload();
                                }
                              },
                            )
                          }
                        />
                      </div>
                    )}
                    </div>
                      {plugin.description ? (
                        <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                          {plugin.description}
                        </p>
                      ) : null}
                    <div className="mt-auto flex items-end gap-2 pt-2">
                      <div className="min-w-0 flex-1">
                      <Note
                        text={notes[key] ?? ""}
                        itemName={name}
                        onSave={(text) => saveNote(key, text)}
                      />
                      </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground"
                      aria-label={`Manage ${name}`}
                      onClick={() =>
                        navigate.experimental_toPluginManagement(plugin.id)
                      }
                    >
                      <Icon name="Settings" className="size-4" />
                    </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      ))}
    </div>
  );
}
