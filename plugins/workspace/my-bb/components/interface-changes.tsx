import { useCallback } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import type { InterfaceChange } from "@/lib/interface-changes";
import {
  AskAgent,
  List,
  Section,
  Status,
  Switch,
  useAction,
  useLoad,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

function useChanges() {
  const rpc = useRpc<typeof rpcContract>();
  const loaded = useLoad(
    useCallback(() => rpc.call("interface_changes"), [rpc]),
  );
  useRealtime("changed", () => void loaded.reload());
  return { rpc, ...loaded };
}

function Rows({
  changes,
  reload,
}: {
  changes: InterfaceChange[];
  reload: () => Promise<void>;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { busy, run } = useAction();
  return (
    <List>
      {changes.map((change) => (
        <li key={change.id} className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="break-words text-sm">{change.title}</div>
            {change.details ? (
              <div className="mt-0.5 break-words text-xs text-muted-foreground">
                {change.details}
              </div>
            ) : null}
          </div>
          {change.on ? null : (
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground"
              disabled={busy !== null}
              aria-label={`Delete "${change.title}" from the list`}
              onClick={() =>
                void run(change.id, "Could not delete the change", async () => {
                  await rpc.call("forget_interface_change", { id: change.id });
                  await reload();
                })
              }
            >
              <Icon name="Trash2" className="size-4" />
            </Button>
          )}
          <Switch
            checked={change.on}
            disabled={busy !== null}
            label={change.title}
            onChange={(on) =>
              void run(change.id, "Could not switch the change", async () => {
                await rpc.call("toggle_interface_change", {
                  id: change.id,
                  on,
                });
                await reload();
              })
            }
          />
        </li>
      ))}
    </List>
  );
}

/** Changes to bb itself: layout, shortcuts and styles. */
export function GeneralChanges() {
  const { data, error, reload } = useChanges();
  const changes = data?.filter((change) => change.plugin === null) ?? [];
  return (
    <Section
      title="Your changes"
      action={
        <AskAgent
          label="New change"
          prompt={
            "Change the interface of bb itself. Use the my-bb skill so the change gets a switch in My BB → Interface → General.\n\nWhat I want: "
          }
        />
      }
    >
      {data === null ? (
        <Status error={error} onRetry={() => void reload()}>
          Loading changes…
        </Status>
      ) : changes.length === 0 ? (
        <Status>bb looks the way it ships.</Status>
      ) : (
        <Rows changes={changes} reload={reload} />
      )}
    </Section>
  );
}

/** Changes to plugins the user installed, one section per plugin. */
export function PluginChanges() {
  const { data, error, reload } = useChanges();
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading changes…
      </Status>
    );
  }
  const groups = new Map<string, { name: string; changes: InterfaceChange[] }>();
  for (const change of data) {
    if (change.plugin === null) continue;
    const group = groups.get(change.plugin.id) ?? {
      name: change.plugin.name,
      changes: [],
    };
    group.changes.push(change);
    groups.set(change.plugin.id, group);
  }
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          What you changed in the plugins you installed.
        </p>
        <AskAgent
          label="New change"
          prompt={
            "Change the interface of a plugin I installed in bb. Use the my-bb skill so the change gets a switch in My BB → Interface → Plugins.\n\nPlugin and what I want: "
          }
        />
      </div>
      {groups.size === 0 ? (
        <Status>Your plugins are at their defaults.</Status>
      ) : (
        [...groups].map(([id, { name, changes }]) => (
          <Section key={id} title={name}>
            <Rows changes={changes} reload={reload} />
          </Section>
        ))
      )}
    </div>
  );
}

/** Applies the styles that are on, in every bb window. */
export function ActiveStyles() {
  const rpc = useRpc<typeof rpcContract>();
  const { data, reload } = useLoad(
    useCallback(() => rpc.call("active_css"), [rpc]),
  );
  useRealtime("changed", () => void reload());
  return data?.css ? <style>{data.css}</style> : null;
}
