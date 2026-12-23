import { useCallback, useState } from "react";
import {
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import {
  List,
  SearchInput,
  Section,
  Status,
  useAction,
  useLoad,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  loadAllowed,
  loadCatalog,
  setAllowed,
  subagentModelsOn,
  type AllowedModel,
  type ModelProvider,
} from "@/lib/subagent-models";

const keyOf = (entry: { providerId: string; model: string }) =>
  `${entry.providerId} ${entry.model}`;

export function Subagents() {
  const sdk = useSdk();
  const { data: on, error, reload } = useLoad(
    useCallback(() => subagentModelsOn(sdk), [sdk]),
  );
  if (on === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading subagent models…
      </Status>
    );
  }
  if (!on) {
    return (
      <Status>
        This page belongs to the Subagent models plugin. Install it or switch it
        on to limit the models of subagents.
      </Status>
    );
  }
  return <Models />;
}

function Models() {
  const sdk = useSdk();
  const infos = experimental_useProviders();
  const { busy, run } = useAction();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const allowed = useLoad(useCallback(() => loadAllowed(sdk), [sdk]));
  const catalog = useLoad(useCallback(() => loadCatalog(sdk), [sdk]));

  if (allowed.data === null) {
    return (
      <Status error={allowed.error} onRetry={() => void allowed.reload()}>
        Loading subagent models…
      </Status>
    );
  }
  const picked = new Set(allowed.data.map(keyOf));
  const change = (entry: AllowedModel, on: boolean) =>
    void run(keyOf(entry), `Could not change ${entry.name}`, async () => {
      await setAllowed(sdk, entry, on);
      await allowed.reload();
    });
  const icon = (id: string) => (
    <ProviderIcon
      providerKind="agent"
      provider={infos.providers.find((info) => info.id === id) ?? { id }}
      className="size-4 shrink-0"
      aria-hidden
    />
  );
  const providerName = (id: string) =>
    catalog.data?.find((provider) => provider.id === id)?.name ?? id;
  const needle = query.trim().toLowerCase();
  const matches = (provider: ModelProvider) =>
    provider.models.filter(({ model, name }) =>
      `${name} ${model} ${provider.name}`.toLowerCase().includes(needle),
    );

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Agents can start subagents only on the models you pick here. Threads you
        start in the app are not limited.
      </p>
      <Section title={`Allowed (${allowed.data.length})`}>
        {allowed.data.length === 0 ? (
          <Status>
            No models picked, so there is no limit. It starts with the first
            model you pick.
          </Status>
        ) : (
          <List>
            {allowed.data.map((entry) => (
              <li
                key={keyOf(entry)}
                className="flex items-center gap-3 px-3 py-2"
              >
                {icon(entry.providerId)}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{entry.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {providerName(entry.providerId)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  disabled={busy !== null}
                  aria-label={`Remove ${entry.name}`}
                  onClick={() => change(entry, false)}
                >
                  <Icon name="X" className="size-4" />
                </Button>
              </li>
            ))}
          </List>
        )}
      </Section>
      <Section title="All models">
        {catalog.data === null ? (
          <Status error={catalog.error} onRetry={() => void catalog.reload()}>
            Loading models…
          </Status>
        ) : (
          <div className="space-y-3">
            <div className="flex">
              <SearchInput
                label="Search models"
                value={query}
                onChange={setQuery}
              />
            </div>
            {catalog.data.map((provider) => {
              const found = matches(provider);
              if (needle !== "" && found.length === 0) return null;
              const shown = needle !== "" || open[provider.id] === true;
              const count = provider.models.filter(({ model }) =>
                picked.has(keyOf({ providerId: provider.id, model })),
              ).length;
              return (
                <div
                  key={provider.id}
                  className="overflow-hidden rounded-lg border border-border bg-card"
                >
                  <button
                    type="button"
                    aria-expanded={shown}
                    disabled={needle !== ""}
                    onClick={() =>
                      setOpen((all) => ({ ...all, [provider.id]: !shown }))
                    }
                    className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent"
                  >
                    {icon(provider.id)}
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {provider.name}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {needle !== ""
                        ? `${found.length} found`
                        : `${count} of ${provider.models.length}`}
                    </span>
                    {needle === "" ? (
                      <Icon
                        name={shown ? "ChevronUp" : "ChevronDown"}
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    ) : null}
                  </button>
                  {provider.error === null ? null : (
                    <p className="px-3 pb-2 text-xs text-destructive">
                      Could not load its models: {provider.error}
                    </p>
                  )}
                  {shown ? (
                    <ul className="max-h-96 divide-y divide-border overflow-y-auto border-t border-border">
                      {found.map(({ model, name }) => {
                        const entry = { providerId: provider.id, model, name };
                        return (
                          <li key={model}>
                            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent">
                              <input
                                type="checkbox"
                                checked={picked.has(keyOf(entry))}
                                disabled={busy !== null}
                                onChange={(event) =>
                                  change(entry, event.target.checked)
                                }
                                className="size-4 shrink-0 cursor-pointer accent-primary"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm">
                                  {name}
                                </span>
                                {name === model ? null : (
                                  <span className="block truncate text-xs text-muted-foreground">
                                    {model}
                                  </span>
                                )}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              );
            })}
            {needle !== "" &&
            catalog.data.every((provider) => matches(provider).length === 0) ? (
              <Status>No matching models.</Status>
            ) : null}
          </div>
        )}
      </Section>
      <p className="text-xs text-muted-foreground">
        The built-in subagents of Claude Code, Codex and Antigravity work as
        before and are not limited here. To switch them off, use "Disable
        provider subagents" or "Use BB child threads" in the settings of the
        provider's plugin.
      </p>
    </div>
  );
}
