import { useCallback, useMemo, useState } from "react";
import {
  useBbNavigate,
  useRpc,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import type { Change, OverviewShortcut, rpcContract } from "../server";
import {
  AskAgent,
  List,
  PluginIcon,
  SearchInput,
  Section,
  Status,
  useAction,
  useLoad,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { loadAllSkills } from "@/lib/load-skills";
import {
  BB_SETTINGS_SHORTCUT_TARGETS,
  MY_BB_SHORTCUT_TARGETS,
  isKnownSettingsSection,
  shortcutKey,
} from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { isMine, isOwnSkill } from "@/lib/setup";
import { scannerUpdate } from "@/lib/scanner-update";
import { GATEWAY, listSchema } from "@/components/mcp-connections";
import { AUTOMATIONS, overviewSchema } from "@/components/automations";

interface PluginSummary {
  id: string;
  name: string;
  enabled: boolean;
  icon: string | null;
  iconUrl: string | null;
  logoUrl: string | null;
  hasSettings: boolean;
  isMine: boolean;
}

interface ShortcutStat {
  value: string;
  hint: string;
  alert?: boolean;
}

interface ResolvedShortcut {
  key: string;
  shortcut: OverviewShortcut;
  label: string;
  icon: string;
  /** Shown under the label: a count from that page, or where it leads. */
  stat: ShortcutStat | null;
  subtitle: string;
  pluginIcon?: {
    icon: string | null;
    shapeUrl: string | null;
    imageUrl: string | null;
  };
}

export function OverviewTab({
  changes,
  shortcuts,
  reload,
  open,
}: {
  changes: Change[];
  shortcuts: OverviewShortcut[];
  reload: () => Promise<void>;
  open: (path: string) => void;
}) {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const { busy, run } = useAction();
  const [logOpen, setLogOpen] = useState(false);
  const [editingShortcuts, setEditingShortcuts] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");

  const { data, error, reload: reloadSummary } = useLoad(
    useCallback(async () => {
      const soft = <T,>(work: Promise<T>) => work.catch(() => null);
      const [
        plugins,
        skills,
        interfaceChanges,
        roles,
        windows,
        mcp,
        localModels,
        automations,
      ] = await Promise.all([
        sdk.plugins.list(),
        soft(loadAllSkills(sdk)),
        soft(rpc.call("interface_changes")),
        soft(rpc.call("roles")),
        soft(rpc.call("context_windows")),
        soft(
          sdk.plugins.callRpc({
            pluginId: GATEWAY,
            method: "connections.list",
            input: null,
            outputSchema: listSchema,
          }),
        ),
        soft(rpc.call("local_models", { refresh: false })),
        soft(
          sdk.plugins.callRpc({
            pluginId: AUTOMATIONS,
            method: "automations_overview",
            input: null,
            outputSchema: overviewSchema,
          }),
        ),
      ]);
      const mine = plugins.plugins.filter(isMine);
      const updates =
        plugins.plugins.filter(
          (plugin) => plugin.updateState.outcome === "update-available",
        ).length + ((await scannerUpdate(sdk, plugins.plugins)) ? 1 : 0);
      const pluginList: PluginSummary[] = plugins.plugins
        .filter((p) => p.enabled)
        .map((p) => ({
          id: p.id,
          name: p.name ?? p.id,
          enabled: p.enabled,
          icon: p.icon ?? null,
          iconUrl: p.iconUrl ?? null,
          logoUrl: p.logoUrl ?? null,
          hasSettings: p.hasSettings,
          isMine: isMine(p),
        }))
        .sort((a, b) => {
          if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
        });

      const stats: Record<string, ShortcutStat> = {
        "plugins/installed": {
          value: String(plugins.plugins.length),
          hint:
            updates > 0
              ? `${updates} with updates`
              : `${mine.length} of them yours`,
          alert: updates > 0,
        },
        "plugins/mine": {
          value: String(mine.length),
          hint: `${plugins.plugins.length} installed in total`,
        },
      };
      if (skills) {
        stats["skills/mine"] = {
          value: String(skills.filter(isOwnSkill).length),
          hint: "Not counting skills from plugins",
        };
      }
      if (interfaceChanges) {
        const on = interfaceChanges.filter((c) => c.on).length;
        const off = interfaceChanges.length - on;
        const hint = off > 0 ? `${off} switched off` : "All switches on";
        stats["interface/general"] = { value: String(on), hint };
        stats["interface/plugins"] = { value: String(on), hint };
      }
      if (roles) {
        stats.agents = roles.available
          ? {
              value: String(roles.roles.length),
              hint: `roles · ${roles.teams.length} teams`,
            }
          : { value: "—", hint: "Agent Roles is off" };
      }
      if (windows) {
        const supported = windows.filter((p) => p.supported);
        const custom = supported.reduce(
          (sum, p) =>
            sum + (p.all !== null ? 1 : 0) + p.models.filter((m) => m.value !== null).length,
          0,
        );
        stats.providers = {
          value: String(windows.length),
          hint: custom > 0 ? `${custom} context windows set` : "All at defaults",
        };
      }
      if (mcp) {
        const on = mcp.connections.filter((c) => c.enabled).length;
        stats.mcp = {
          value: String(mcp.connections.length),
          hint: on > 0 ? `${on} switched on` : "All switched off",
        };
      }
      if (localModels) {
        const outdated = localModels.models.filter((m) => m.outdated).length;
        stats["local-models"] = {
          value: String(localModels.models.length),
          hint:
            outdated > 0
              ? `${outdated} with updates`
              : localModels.models.length === 0
                ? "None installed"
                : "All up to date",
          alert: outdated > 0,
        };
      }
      if (automations) {
        const active = automations.automations.filter(
          (a) => a.automation.enabled !== false,
        ).length;
        stats.automations = {
          value: String(automations.automations.length),
          hint: `${active} active`,
        };
      }

      return {
        stats,
        plugins: pluginList,
      };
    }, [sdk, rpc]),
  );

  const pluginById = useMemo(
    () => new Map((data?.plugins ?? []).map((p) => [p.id, p])),
    [data?.plugins],
  );

  const resolvedShortcuts = useMemo<ResolvedShortcut[]>(() => {
    const out: ResolvedShortcut[] = [];
    for (const sc of shortcuts) {
      const key = shortcutKey(sc);
      if (sc.kind === "my-bb") {
        const meta = MY_BB_SHORTCUT_TARGETS.find((t) => t.path === sc.path);
        if (!meta) continue;
        out.push({
          key,
          shortcut: sc,
          label: meta.label,
          icon: meta.icon,
          stat: data?.stats[sc.path] ?? null,
          subtitle: meta.subtitle,
        });
      } else if (sc.kind === "settings") {
        const meta = BB_SETTINGS_SHORTCUT_TARGETS.find(
          (t) => t.section === sc.section,
        );
        if (!meta) continue;
        out.push({
          key,
          shortcut: sc,
          label: meta.label,
          icon: meta.icon,
          stat: null,
          subtitle: meta.subtitle,
        });
      } else {
        const plugin = pluginById.get(sc.pluginId);
        out.push({
          key,
          shortcut: sc,
          label: plugin?.name ?? sc.pluginId,
          icon: plugin?.icon ?? "Plug02",
          stat: null,
          subtitle: plugin ? "Plugin settings" : "Plugin is off or removed",
          pluginIcon: plugin
            ? {
                icon: plugin.icon,
                shapeUrl: plugin.iconUrl,
                imageUrl: plugin.logoUrl,
              }
            : undefined,
        });
      }
    }
    return out;
  }, [shortcuts, pluginById, data?.stats]);

  const activeShortcutKeys = useMemo(
    () => new Set(shortcuts.map(shortcutKey)),
    [shortcuts],
  );

  const saveShortcuts = (next: OverviewShortcut[]) =>
    run("shortcuts", "Could not update shortcuts", async () => {
      await rpc.call("set_shortcuts", { shortcuts: next });
      await reload();
    });

  const toggleShortcut = (target: OverviewShortcut) => {
    const key = shortcutKey(target);
    const exists = activeShortcutKeys.has(key);
    const next = exists
      ? shortcuts.filter((item) => shortcutKey(item) !== key)
      : [...shortcuts, target];
    void saveShortcuts(next);
  };

  const moveShortcut = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= shortcuts.length) return;
    const next = [...shortcuts];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    void saveShortcuts(next);
  };

  const openShortcut = (sc: OverviewShortcut) => {
    if (sc.kind === "my-bb") {
      open(sc.path);
      return;
    }
    if (sc.kind === "settings") {
      if (isKnownSettingsSection(sc.section)) {
        navigate.experimental_toSettings({ section: sc.section });
      }
      return;
    }
    navigate.experimental_toPluginManagement(sc.pluginId);
  };

  const exportSetup = () =>
    run("export", "Could not export your setup", async () => {
      const { json } = await rpc.call("export_setup");
      const url = URL.createObjectURL(
        new Blob([json], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `my-bb-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });

  const q = pickerQuery.trim().toLowerCase();
  const filteredSettings = useMemo(
    () =>
      BB_SETTINGS_SHORTCUT_TARGETS.filter(
        (item) =>
          !q ||
          item.label.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q),
      ),
    [q],
  );
  const filteredMyBb = useMemo(
    () =>
      MY_BB_SHORTCUT_TARGETS.filter(
        (item) =>
          !q ||
          item.label.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q),
      ),
    [q],
  );
  const filteredPlugins = useMemo(
    () =>
      (data?.plugins ?? []).filter(
        (plugin) =>
          !q ||
          plugin.name.toLowerCase().includes(q) ||
          plugin.id.toLowerCase().includes(q),
      ),
    [data?.plugins, q],
  );

  return (
    <div className="space-y-6">
      {/* Minimalist Quick Access shortcuts */}
      <Section
        title="Quick access"
        action={
          <div className="flex items-center gap-1.5">
            {resolvedShortcuts.length > 0 ? (
              <Button
                variant={editingShortcuts ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setEditingShortcuts((prev) => !prev)}
              >
                <Icon
                  name={editingShortcuts ? "Check" : "Settings"}
                  className="size-3.5"
                />
                {editingShortcuts ? "Done" : "Edit"}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPickerQuery("");
                setPickerOpen(true);
              }}
            >
              <Icon name="Plus" className="size-3.5" />
              Add shortcut
            </Button>
          </div>
        }
      >
        {resolvedShortcuts.length === 0 ? (
          <Status>
            Pin your most-used BB settings, My BB pages, or plugin settings here
            for one-click access.
          </Status>
        ) : (
          <div
            className={cn(
              "grid gap-2 sm:gap-3",
              editingShortcuts
                ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
                : "grid-cols-2 sm:grid-cols-3",
            )}
          >
            {resolvedShortcuts.map((item, idx) => (
              <div
                key={item.key}
                className={cn(
                  "group relative flex min-w-0 rounded-lg border border-border bg-card transition-colors",
                  editingShortcuts
                    ? "items-center gap-2 px-2.5 py-2 sm:gap-2.5 sm:px-3"
                    : "hover:bg-state-hover",
                )}
              >
                {editingShortcuts ? (
                  <>
                    {item.pluginIcon ? (
                      <PluginIcon
                        icon={item.pluginIcon.icon}
                        shapeUrl={item.pluginIcon.shapeUrl}
                        imageUrl={item.pluginIcon.imageUrl}
                      />
                    ) : (
                      <span
                        aria-hidden
                        className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-background/60 text-muted-foreground sm:size-7"
                      >
                        <Icon name={item.icon} className="size-3.5 sm:size-4" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {item.label}
                    </span>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground"
                        disabled={busy !== null || idx === 0}
                        aria-label={`Move ${item.label} left`}
                        onClick={() => moveShortcut(idx, -1)}
                      >
                        <Icon name="ChevronLeft" className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground"
                        disabled={
                          busy !== null || idx === resolvedShortcuts.length - 1
                        }
                        aria-label={`Move ${item.label} right`}
                        onClick={() => moveShortcut(idx, 1)}
                      >
                        <Icon name="ChevronRight" className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground hover:text-destructive"
                        disabled={busy !== null}
                        aria-label={`Remove ${item.label}`}
                        onClick={() => toggleShortcut(item.shortcut)}
                      >
                        <Icon name="X" className="size-3.5" />
                      </Button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => openShortcut(item.shortcut)}
                    className="flex min-w-0 flex-1 cursor-pointer flex-col p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-3.5"
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[11px] leading-tight text-muted-foreground sm:text-sm">
                        {item.label}
                      </span>
                      {item.pluginIcon ? (
                        <PluginIcon
                          icon={item.pluginIcon.icon}
                          shapeUrl={item.pluginIcon.shapeUrl}
                          imageUrl={item.pluginIcon.imageUrl}
                        />
                      ) : (
                        <span
                          aria-hidden
                          className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border bg-background/60 text-muted-foreground transition-colors group-hover:text-foreground sm:size-7"
                        >
                          <Icon name={item.icon} className="size-3 sm:size-3.5" />
                        </span>
                      )}
                    </span>
                    <span className="mt-1 text-xl font-medium tabular-nums sm:mt-1.5 sm:text-2xl">
                      {item.stat?.value ?? (
                        <Icon
                          name="ArrowUpRight"
                          className="size-5 text-muted-foreground transition-colors group-hover:text-foreground"
                        />
                      )}
                    </span>
                    <span
                      className={cn(
                        "mt-1 w-full truncate text-[11px] sm:text-xs",
                        item.stat?.alert ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {item.stat?.hint ?? item.subtitle}
                    </span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* Primary actions */}
      <div className="flex flex-wrap gap-2">
        <AskAgent
          label="Customize with an agent"
          prompt={
            "Customize my bb. When it works, log it with `bb my-bb log`.\n\nWhat I want: "
          }
        />
        <Button
          variant="outline"
          size="sm"
          disabled={busy !== null}
          onClick={() => void exportSetup()}
        >
          <Icon name="Download" className="size-4" />
          {busy === "export" ? "Exporting…" : "Export setup"}
        </Button>
      </div>

      {/* Collapsible Change log */}
      <section>
        <h2 className="mb-2">
          <button
            type="button"
            aria-expanded={logOpen}
            onClick={() => setLogOpen(!logOpen)}
            className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon
              name="ChevronRight"
              className={cn(
                "size-4 text-muted-foreground transition-transform",
                logOpen && "rotate-90",
              )}
            />
            <Icon name="FileText" className="size-4 text-muted-foreground" />
            Change log
            <span className="font-normal tabular-nums text-muted-foreground">
              {changes.length}
            </span>
          </button>
        </h2>
        {logOpen ? (
          <>
            <form
              className="mb-3 space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void run("add", "Could not add the entry", async () => {
                  await rpc.call("add_change", { title, details });
                  setTitle("");
                  setDetails("");
                  await reload();
                });
              }}
            >
              <div className="flex gap-2">
                <Input
                  value={title}
                  maxLength={200}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="What did you change?"
                  aria-label="What did you change?"
                />
                <Button
                  type="submit"
                  disabled={busy !== null || title.trim() === ""}
                >
                  Add
                </Button>
              </div>
              {title.trim() === "" ? null : (
                <Input
                  value={details}
                  maxLength={2000}
                  onChange={(event) => setDetails(event.target.value)}
                  placeholder="Where it lives, how to undo it (optional)"
                  aria-label="Details"
                />
              )}
            </form>
            {changes.length === 0 ? (
              <Status>
                Nothing logged yet. Agents add an entry here after they
                customize your bb.
              </Status>
            ) : (
              <List>
                {changes.map((change) => (
                  <li
                    key={change.id}
                    className="flex items-start gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm">{change.title}</div>
                      {change.details ? (
                        <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                          {change.details}
                        </p>
                      ) : null}
                      <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
                        <time dateTime={change.createdAt}>
                          {new Date(change.createdAt).toLocaleDateString()}
                        </time>
                        {change.threadId === null ? null : (
                          <a
                            href={navigate.experimental_threadHref(
                              change.threadId,
                            )}
                            className="hover:underline"
                          >
                            Open thread
                          </a>
                        )}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground"
                      disabled={busy !== null}
                      aria-label={`Remove log entry "${change.title}"`}
                      onClick={() =>
                        void run(
                          change.id,
                          "Could not remove the entry",
                          async () => {
                            await rpc.call("remove_change", { id: change.id });
                            await reload();
                          },
                        )
                      }
                    >
                      <Icon name="Trash2" className="size-4" />
                    </Button>
                  </li>
                ))}
              </List>
            )}
          </>
        ) : null}
      </section>

      {/* Shortcut Picker Dialog */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Quick access shortcuts</DialogTitle>
            <DialogDescription>
              Pick the BB settings, My BB sections, and plugins you open most
              often.
            </DialogDescription>
          </DialogHeader>
          <SearchInput
            label="Filter sections, settings, or plugins…"
            value={pickerQuery}
            onChange={setPickerQuery}
          />
          <div className="mt-1 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {filteredSettings.length > 0 ? (
              <div>
                <div className="mb-1.5 text-xs font-medium text-muted-foreground">
                  BB Settings
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {filteredSettings.map((item) => {
                    const target: OverviewShortcut = {
                      kind: "settings",
                      section: item.section,
                    };
                    const active = activeShortcutKeys.has(shortcutKey(target));
                    return (
                      <button
                        key={item.section}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => toggleShortcut(target)}
                        className={cn(
                          "flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors hover:bg-state-hover",
                          active
                            ? "border-foreground bg-state-hover/60"
                            : "border-border",
                        )}
                      >
                        <Icon
                          name={item.icon}
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                        <span className="min-w-0 flex-1 truncate text-xs font-medium">
                          {item.label}
                        </span>
                        {active ? (
                          <Icon name="Check" className="size-3.5 shrink-0" />
                        ) : (
                          <Icon
                            name="Plus"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {filteredMyBb.length > 0 ? (
              <div>
                <div className="mb-1.5 text-xs font-medium text-muted-foreground">
                  My BB
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {filteredMyBb.map((item) => {
                    const target: OverviewShortcut = {
                      kind: "my-bb",
                      path: item.path,
                    };
                    const active = activeShortcutKeys.has(shortcutKey(target));
                    return (
                      <button
                        key={item.path}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => toggleShortcut(target)}
                        className={cn(
                          "flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors hover:bg-state-hover",
                          active
                            ? "border-foreground bg-state-hover/60"
                            : "border-border",
                        )}
                      >
                        <Icon
                          name={item.icon}
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                        <span className="min-w-0 flex-1 truncate text-xs font-medium">
                          {item.label}
                        </span>
                        {active ? (
                          <Icon name="Check" className="size-3.5 shrink-0" />
                        ) : (
                          <Icon
                            name="Plus"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {filteredPlugins.length > 0 ? (
              <div>
                <div className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Installed plugins
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {filteredPlugins.map((plugin) => {
                    const target: OverviewShortcut = {
                      kind: "plugin",
                      pluginId: plugin.id,
                    };
                    const active = activeShortcutKeys.has(shortcutKey(target));
                    return (
                      <button
                        key={plugin.id}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => toggleShortcut(target)}
                        className={cn(
                          "flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors hover:bg-state-hover",
                          active
                            ? "border-foreground bg-state-hover/60"
                            : "border-border",
                        )}
                      >
                        <PluginIcon
                          icon={plugin.icon}
                          shapeUrl={plugin.iconUrl}
                          imageUrl={plugin.logoUrl}
                        />
                        <span className="min-w-0 flex-1 truncate text-xs font-medium">
                          {plugin.name}
                        </span>
                        {active ? (
                          <Icon name="Check" className="size-3.5 shrink-0" />
                        ) : (
                          <Icon
                            name="Plus"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {filteredSettings.length === 0 &&
            filteredMyBb.length === 0 &&
            filteredPlugins.length === 0 ? (
              <Status>No matching destinations.</Status>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
