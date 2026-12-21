import { type ComponentProps, useCallback, useEffect, useRef, useState } from "react";
import {
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders,
  useBbNavigate,
  useRealtime,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import type { ModelWindow, ProviderWindow } from "../lib/context-windows";
import { List, SearchInput, Status, errorText, useLoad } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const STEPS = [
  32_000, 64_000, 100_000, 128_000, 200_000, 256_000, 400_000, 500_000,
  750_000, 1_000_000,
];
const FALLBACK_MAX = 1_000_000;

function tokens(value: number): string {
  if (value >= 1_000_000) return `${+(value / 1_000_000).toFixed(2)}M`;
  return `${Math.round(value / 1000)}k`;
}

/** Fixed steps between min and max, plus the default and the maximum. */
function stepsFor(min: number, max: number, extra: (number | null)[]): number[] {
  const set = new Set(STEPS.filter((v) => v >= min && v <= max));
  for (const v of [max, ...extra]) if (v !== null && v >= min && v <= max) set.add(v);
  return [...set].sort((a, b) => a - b);
}

function nearest(steps: number[], value: number): number {
  let best = 0;
  for (let i = 0; i < steps.length; i++) {
    if (Math.abs(steps[i]! - value) < Math.abs(steps[best]! - value)) best = i;
  }
  return best;
}

/** Most common default among the models, for the "All models" slider. */
function usualDefault(models: ModelWindow[]): number | null {
  const counts = new Map<number, number>();
  for (const m of models) {
    if (m.default !== null) counts.set(m.default, (counts.get(m.default) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [value, count] of counts) {
    if (best === null || count > counts.get(best)!) best = value;
  }
  return best;
}

function SliderRow({
  label,
  sub,
  steps,
  shown,
  defaultValue,
  explicit,
  hint,
  onSave,
}: {
  label: string;
  sub?: string;
  steps: number[];
  /** Where the thumb sits before the user moves it. */
  shown: number;
  defaultValue: number | null;
  /** The value the user set here, or null. */
  explicit: number | null;
  /** Why the shown value is what it is, when nothing is set here. */
  hint: string;
  onSave: (value: number | null) => Promise<void>;
}) {
  const [index, setIndex] = useState(() => nearest(steps, shown));
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setIndex(nearest(steps, shown)), [shown, steps.join()]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const value = steps[index] ?? shown;
  const save = (next: number | null) => {
    setSaving(true);
    void onSave(next).finally(() => setSaving(false));
  };
  const move = (next: number) => {
    setIndex(next);
    if (timer.current) clearTimeout(timer.current);
    // One save after the thumb stops, not one per step.
    timer.current = setTimeout(() => save(steps[next]!), 450);
  };
  const pending = steps[index] !== shown;
  const min = steps[0];
  const max = steps[steps.length - 1];
  const range =
    min !== undefined && max !== undefined
      ? `${tokens(min)} – ${tokens(max)}${defaultValue !== null ? ` · default ${tokens(defaultValue)}` : ""}`
      : "";
  return (
    <li className="flex items-center gap-3 px-3 py-2" title={explicit === null ? hint : undefined}>
      <div className="w-24 min-w-0 shrink-0 sm:w-44">
        <div className="truncate text-sm">{label}</div>
        {sub ? (
          <div className="truncate text-[11px] text-muted-foreground">{sub}</div>
        ) : null}
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(0, steps.length - 1)}
        step={1}
        value={index}
        disabled={saving || steps.length < 2}
        title={range}
        aria-label={`${label} context window`}
        aria-valuetext={tokens(value)}
        onChange={(event) => move(Number(event.target.value))}
        className="min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-default"
      />
      <span
        className={cn(
          "w-12 shrink-0 text-right text-sm tabular-nums",
          explicit !== null || pending ? "font-medium" : "text-muted-foreground",
        )}
      >
        {tokens(value)}
      </span>
      <span className="flex w-7 shrink-0 justify-end">
        {explicit !== null ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            disabled={saving}
            aria-label={`Reset ${label} to default`}
            onClick={() => save(null)}
          >
            <Icon name="RotateCcw" className="size-3.5" />
          </Button>
        ) : null}
      </span>
    </li>
  );
}

type ProviderInfoLike = ComponentProps<typeof ProviderIcon>["provider"];

function ProviderName({ id, name, info }: { id: string; name: string; info?: ProviderInfoLike }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <ProviderIcon
        providerKind="agent"
        provider={info ?? { id }}
        className="size-4 shrink-0"
        aria-hidden
      />
      <span className="truncate text-sm font-medium">{name}</span>
    </span>
  );
}

function ProviderCard({
  provider,
  info,
  save,
}: {
  provider: ProviderWindow;
  info?: ProviderInfoLike;
  save: (model: string | null, value: number | null) => Promise<void>;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ModelWindow[]>([]);
  const [added, setAdded] = useState<ModelWindow[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!provider.searchable || query.trim().length < 2) {
      setFound([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void rpc
        .call("context_window_search", { providerId: provider.id, text: query })
        .then((rows) => live && setFound(rows))
        .catch(() => live && setFound([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, provider.id, provider.searchable, rpc]);


  const models = [
    ...provider.models,
    ...added.filter((a) => !provider.models.some((m) => m.id === a.id)),
  ];
  const allMax = Math.max(
    ...models.map((m) => m.max ?? m.default ?? 0),
    usualDefault(models) ?? 0,
  ) || FALLBACK_MAX;
  const usual = usualDefault(models);
  const customized = models.filter((m) => m.value !== null).length;
  const allSteps = stepsFor(provider.min, allMax, [usual]);
  return (
    <section className="space-y-2">
      <div title={provider.note}>
        <h2>
          <ProviderName id={provider.id} name={provider.name} info={info} />
        </h2>
        {provider.error ? (
          <p className="mt-0.5 text-xs text-destructive">
            Could not load its models: {provider.error}
          </p>
        ) : null}
      </div>
      <List>
        <SliderRow
          label="All models"
          steps={allSteps}
          shown={provider.all ?? usual ?? allMax}
          defaultValue={usual}
          explicit={provider.all}
          hint="Not set: each model keeps the provider's own window."
          onSave={(value) => save(null, value)}
        />
        <li>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent"
          >
            <span>
              Per model ({models.length})
              {customized > 0 ? ` · ${customized} set` : ""}
            </span>
            <Icon name={open ? "ChevronUp" : "ChevronDown"} className="size-3.5" />
          </button>
        </li>
        {models
          .filter((m) => open || m.value !== null || added.some((a) => a.id === m.id))
          .map((model) => {
          const max = model.max ?? model.default ?? FALLBACK_MAX;
          const steps = stepsFor(provider.min, max, [model.default]);
          const inherited =
            provider.all !== null ? Math.min(provider.all, max) : null;
          const shown = model.value ?? inherited ?? model.default ?? max;
          return (
            <SliderRow
              key={model.id}
              label={model.name}
              sub={
                model.name === model.id
                  ? model.default === null
                    ? "Default unknown"
                    : undefined
                  : model.id
              }
              steps={steps}
              shown={shown}
              defaultValue={model.default}
              explicit={model.value}
              hint={
                inherited !== null
                  ? `From All models: ${tokens(inherited)}`
                  : model.default === null
                    ? "Provider's own window (size unknown)"
                    : "Provider's default"
              }
              onSave={(value) => save(model.id, value)}
            />
          );
        })}
      </List>
      {provider.searchable ? (
        <div className="space-y-1">
          <SearchInput
            label={`Find a ${provider.name} model to set its own value`}
            value={query}
            onChange={setQuery}
          />
          {found.length > 0 ? (
            <List>
              {found.map((model) => (
                <li key={model.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      setAdded((list) => [...list.filter((m) => m.id !== model.id), model]);
                      setQuery("");
                    }}
                  >
                    <span className="truncate">{model.id}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {model.default === null ? "default unknown" : tokens(model.default)}
                    </span>
                  </button>
                </li>
              ))}
            </List>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function Providers() {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const { providers: infos } = experimental_useProviders();
  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("context_windows"), [rpc]),
  );
  useRealtime("changed", () => void reload());
  const infoFor = (id: string) => infos.find((p) => p.id === id);
  const header = (
    <div className="flex items-center justify-between gap-3">
      <h1 className="truncate text-sm text-muted-foreground">Context windows</h1>
      <Button
        variant="outline"
        size="sm"
        className="shrink-0"
        onClick={() => navigate.experimental_toSettings({ section: "providers" })}
      >
        <Icon name="Settings" className="size-3.5" />
        Provider settings in bb
        <Icon name="ArrowUpRight" className="size-3.5 text-muted-foreground" />
      </Button>
    </div>
  );
  if (data === null) {
    return (
      <div className="space-y-5">
        {header}
        <Status error={error} onRetry={() => void reload()}>
          Loading providers…
        </Status>
      </div>
    );
  }
  const save = (providerId: string) => async (model: string | null, value: number | null) => {
    try {
      await rpc.call("set_context_window", { providerId, model, value });
      await reload();
    } catch (cause) {
      toast.error("Could not save the context window", {
        description: errorText(cause),
      });
    }
  };
  const supported = data.filter((p) => p.supported);
  const other = data.filter((p) => !p.supported);
  return (
    <div className="space-y-6">
      {header}
      {supported.map((provider) => (
        <ProviderCard
          key={provider.id}
          provider={provider}
          info={infoFor(provider.id)}
          save={save(provider.id)}
        />
      ))}
      {other.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-xs text-muted-foreground">No context window setting</h2>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {other.map((provider) => (
              <span key={provider.id} title={provider.note}>
                <ProviderName id={provider.id} name={provider.name} info={infoFor(provider.id)} />
              </span>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
