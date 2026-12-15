// Interface changes as switches. The list is read from bb's live settings, so
// it also shows what the user changed by hand. Switching a change off puts the
// default back and keeps the user's value here until it is switched on again.
import { randomUUID } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { LAYOUT_LABELS } from "./labels";
import { changedPreferences, isMine } from "./setup";
import { formatShortcut, formatValue } from "./format";

export const interfaceChangeSchema = z.object({
  id: z.string(),
  title: z.string(),
  details: z.string(),
  on: z.boolean(),
  /** A CSS style added through My BB, which can be deleted for good. */
  isStyle: z.boolean(),
  /** null for bb itself, else the plugin the user installed. */
  plugin: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type InterfaceChange = z.infer<typeof interfaceChangeSchema>;

export interface Style {
  id: string;
  title: string;
  details: string;
  pluginId: string | null;
  css: string;
  on: boolean;
}

export const styleInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  details: z.string().trim().max(2000),
  pluginId: z.string().min(1).nullable(),
  css: z
    .string()
    .trim()
    .min(1)
    .max(20_000)
    // Styles run in every bb window: they must not call out to the network.
    .refine((css) => !/@import|url\(\s*["']?\s*(https?:)?\/\//i.test(css), {
      message: "CSS must not load anything from the network",
    }),
});
const MAX_STYLES = 100;

/** Lists where each item is a separate change, such as one hidden button. */
const ITEM_LISTS: Record<string, string> = {
  "sidebar.hiddenFooterItems": "Footer button moved to More",
  "sidebar.hiddenGroups": "Thread group moved to More",
};

type Parked = Record<string, unknown>;
type Preferences = BbPluginApi["sdk"]["system"]["uiPreferences"];
type SetArgs = Parameters<Preferences["set"]>[0];
type Overrides = Awaited<
  ReturnType<BbPluginApi["sdk"]["system"]["config"]>
>["keybindingOverrides"];
type SettingValues = Parameters<
  BbPluginApi["sdk"]["plugins"]["updateSettings"]
>[0]["values"];

/** A change with the two ways to flip it. `value` is what "on" means. */
interface Entry extends InterfaceChange {
  value: unknown;
  turnOff: () => Promise<unknown>;
  turnOn: () => Promise<unknown>;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function createInterfaceChanges(bb: BbPluginApi) {
  const readParked = async () =>
    (await bb.storage.kv.get<Parked>("parked")) ?? {};
  const readStyles = async () =>
    (await bb.storage.kv.get<Style[]>("styles")) ?? [];

  async function preferenceEntries(parked: Parked): Promise<Entry[]> {
    const { preferences } = await bb.sdk.system.uiPreferences.list();
    const all = preferences as Record<
      string,
      { revision: number; value: unknown }
    >;
    const live = new Map(
      changedPreferences(preferences).map(({ key, value }) => [key, value]),
    );
    const set = async (key: string, next: (current: unknown) => unknown) => {
      const fresh = (await bb.sdk.system.uiPreferences.list())
        .preferences as typeof all;
      const current = fresh[key];
      if (current === undefined) throw new Error(`bb has no setting ${key}`);
      await bb.sdk.system.uiPreferences.set({
        key,
        value: next(current.value),
        expectedRevision: current.revision,
      } as SetArgs);
    };
    const asList = (value: unknown) =>
      Array.isArray(value) ? value.map(String) : [];
    const entries: Entry[] = [];
    for (const key of Object.keys(all)) {
      const itemLabel = ITEM_LISTS[key];
      if (itemLabel !== undefined) {
        const prefix = `pref:${key}:`;
        const on = asList(live.get(key));
        const off = Object.keys(parked)
          .filter((id) => id.startsWith(prefix))
          .map((id) => id.slice(prefix.length))
          .filter((item) => !on.includes(item));
        for (const item of [...on, ...off]) {
          entries.push({
            id: prefix + item,
            title: `${itemLabel}: ${item.replace(/^builtin:/, "")}`,
            details: "",
            on: on.includes(item),
            isStyle: false,
            plugin: null,
            value: item,
            turnOff: () =>
              set(key, (value) => asList(value).filter((i) => i !== item)),
            turnOn: () =>
              set(key, (value) => [
                ...asList(value).filter((i) => i !== item),
                item,
              ]),
          });
        }
        continue;
      }
      const id = `pref:${key}`;
      if (!live.has(key) && !(id in parked)) continue;
      const on = live.has(key);
      const value = on ? live.get(key) : parked[id];
      entries.push({
        id,
        title: LAYOUT_LABELS[key] ?? key,
        details: formatValue(value),
        on,
        isStyle: false,
        plugin: null,
        value,
        turnOff: () =>
          bb.sdk.system.uiPreferences.reset({ key: key as SetArgs["key"] }),
        turnOn: () => set(key, () => value),
      });
    }
    return entries;
  }

  async function shortcutEntries(parked: Parked): Promise<Entry[]> {
    const readOverrides = async () =>
      (await bb.sdk.system.config()).keybindingOverrides;
    const overrideId = (item: Overrides[number]) =>
      `shortcut:${item.command}:${item.platform ?? ""}`;
    const live = await readOverrides();
    const liveIds = live.map(overrideId);
    const off = Object.entries(parked)
      .filter(([id]) => id.startsWith("shortcut:") && !liveIds.includes(id))
      .map(([, value]) => value as Overrides[number]);
    return [...live, ...off].map((item) => {
      const id = overrideId(item);
      const others = async () =>
        (await readOverrides()).filter((other) => overrideId(other) !== id);
      return {
        id,
        title: `Shortcut: ${item.command}`,
        details: formatShortcut(item.shortcut),
        on: liveIds.includes(id),
        isStyle: false,
        plugin: null,
        value: item,
        turnOff: async () =>
          bb.sdk.system.updateKeyboardSettings(await others()),
        turnOn: async () =>
          bb.sdk.system.updateKeyboardSettings([...(await others()), item]),
      };
    });
  }

  type Plugin = Awaited<
    ReturnType<BbPluginApi["sdk"]["plugins"]["list"]>
  >["plugins"][number];

  async function settingEntries(
    parked: Parked,
    plugins: Plugin[],
  ): Promise<Entry[]> {
    const perPlugin = await Promise.all(
      plugins
        .filter((p) => isMine(p) && p.enabled && p.hasSettings)
        .map(async (plugin): Promise<Entry[]> => {
          // A plugin that failed to load has no readable settings.
          const response = await bb.sdk.plugins
            .getSettings({ pluginId: plugin.id })
            .catch(() => null);
          if (response === null) return [];
          return Object.entries(response.schema).flatMap(([key, field]) => {
            if (field.type === "string" && field.secret) return [];
            const id = `plugin:${plugin.id}:${key}`;
            const current = response.values[key];
            const on = current !== undefined && !same(current, field.default);
            if (!on && !(id in parked)) return [];
            const value = on ? current : parked[id];
            const write = (next: unknown) =>
              bb.sdk.plugins.updateSettings({
                pluginId: plugin.id,
                values: { [key]: next } as SettingValues,
              });
            return [
              {
                id,
                title: field.label,
                details: formatValue(value),
                on,
                isStyle: false,
                plugin: { id: plugin.id, name: plugin.name ?? plugin.id },
                value,
                turnOff: () => write(field.default ?? null),
                turnOn: () => write(value),
              },
            ];
          });
        }),
    );
    return perPlugin.flat();
  }

  const setStyle = async (id: string, on: boolean) =>
    bb.storage.kv.set(
      "styles",
      (await readStyles()).map((style) =>
        style.id === id ? { ...style, on } : style,
      ),
    );

  async function entries(): Promise<Entry[]> {
    const [parked, styles, { plugins }] = await Promise.all([
      readParked(),
      readStyles(),
      bb.sdk.plugins.list(),
    ]);
    const [preferences, shortcuts, settings] = await Promise.all([
      preferenceEntries(parked),
      shortcutEntries(parked),
      settingEntries(parked, plugins),
    ]);
    const styleEntries = styles.map((style): Entry => {
      const plugin = plugins.find((p) => p.id === style.pluginId);
      return {
        id: `style:${style.id}`,
        title: style.title,
        details: style.details,
        on: style.on,
        isStyle: true,
        plugin:
          style.pluginId === null
            ? null
            : { id: style.pluginId, name: plugin?.name ?? style.pluginId },
        value: null,
        turnOff: () => setStyle(style.id, false),
        turnOn: () => setStyle(style.id, true),
      };
    });
    return [...preferences, ...shortcuts, ...styleEntries, ...settings];
  }

  async function list(): Promise<InterfaceChange[]> {
    return (await entries()).map(
      ({ value: _value, turnOff: _off, turnOn: _on, ...change }) => change,
    );
  }

  /** Returns false when there is no such change. */
  async function toggle(id: string, on: boolean): Promise<boolean> {
    const entry = (await entries()).find((item) => item.id === id);
    if (entry === undefined) return false;
    if (entry.on === on) return true;
    if (on) {
      await entry.turnOn();
      if (!entry.isStyle) await forgetParked(id);
      return true;
    }
    // Saved before bb is changed, so a failure cannot lose the value.
    if (!entry.isStyle) {
      await bb.storage.kv.set("parked", {
        ...(await readParked()),
        [id]: entry.value,
      });
    }
    await entry.turnOff();
    return true;
  }

  async function forgetParked(id: string) {
    const { [id]: _removed, ...rest } = await readParked();
    await bb.storage.kv.set("parked", rest);
  }

  /** Deletes a style, or the saved value of a change that is off. */
  async function forget(id: string): Promise<boolean> {
    const entry = (await entries()).find((item) => item.id === id);
    if (entry === undefined || (entry.on && !entry.isStyle)) return false;
    if (entry.isStyle) {
      await bb.storage.kv.set(
        "styles",
        (await readStyles()).filter((style) => `style:${style.id}` !== id),
      );
    } else {
      await forgetParked(id);
    }
    return true;
  }

  async function addStyle(
    input: z.infer<typeof styleInputSchema>,
  ): Promise<Style> {
    const styles = await readStyles();
    if (styles.length >= MAX_STYLES) {
      throw new Error(`There are already ${MAX_STYLES} styles. Remove some first.`);
    }
    let pluginId = input.pluginId;
    if (pluginId !== null) {
      const { plugins } = await bb.sdk.plugins.list();
      const plugin = plugins.find((p) => p.id === pluginId);
      if (plugin === undefined) {
        throw new Error(`No installed plugin has the id ${pluginId}`);
      }
      // Plugins that ship with bb count as bb itself.
      if (!isMine(plugin)) pluginId = null;
    }
    const style: Style = {
      ...input,
      pluginId,
      id: randomUUID().slice(0, 8),
      on: true,
    };
    await bb.storage.kv.set("styles", [...styles, style]);
    return style;
  }

  return {
    list,
    toggle,
    forget,
    addStyle,
    readParked,
    readStyles,
    activeCss: async () =>
      (await readStyles())
        .filter((style) => style.on)
        .map((style) => style.css)
        .join("\n"),
  };
}
