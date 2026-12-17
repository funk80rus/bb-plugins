import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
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
  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm">{label}</div>
          {sub ? (
            <div className="truncate text-xs text-muted-foreground">{sub}</div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "text-sm tabular-nums",
              explicit !== null || pending ? "font-medium" : "text-muted-foreground",
            )}
          >
            {tokens(value)}
          </span>
          {explicit !== null ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={saving}
              onClick={() => save(null)}
            >
              Reset
            </Button>
          ) : null}
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(0, steps.length - 1)}
        step={1}
        value={index}
        disabled={saving || steps.length < 2}
        aria-label={`${label} context window`}
        aria-valuetext={tokens(value)}
        onChange={(event) => move(Number(event.target.value))}
        className="mt-2 w-full cursor-pointer accent-primary disabled:cursor-default"
      />
      <div className="relative mt-0.5 h-4 text-[10px] text-muted-foreground">
        {steps.map((step, i) => {
          const left = steps.length > 1 ? (i / (steps.length - 1)) * 100 : 0;
          const isDefault = step === defaultValue;
          // Label the ends and the default; the rest only as ticks.
          if (!isDefault && i !== 0 && i !== steps.length - 1) return null;
          return (
            <span
              key={step}
              className={cn(
                "absolute whitespace-nowrap",
                isDefault && "font-medium text-foreground",
              )}
              style={{
                left: `${left}%`,
                transform:
                  i === 0 ? "none" : i === steps.length - 1 ? "translateX(-100%)" : "translateX(-50%)",
              }}
            >
              {tokens(step)}
              {isDefault ? " · default" : ""}
            </span>
          );
        })}
      </div>
      {explicit === null ? (
        <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
      ) : null}
    </li>
  );
}

function ProviderCard({
  provider,
  save,
}: {
  provider: ProviderWindow;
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

  if (!provider.supported) {
    return (
      <section className="rounded-lg border border-border bg-card px-4 py-3">
        <h2 className="text-sm font-medium">{provider.name}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{provider.note}</p>
      </section>
    );
  }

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
      <div>
        <h2 className="text-sm font-medium">{provider.name}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{provider.note}</p>
        {provider.error ? (
          <p className="mt-0.5 text-xs text-destructive">
            Could not load its models: {provider.error}
          </p>
        ) : null}
      </div>
      <List>
        <SliderRow
          label="All models"
          sub="For every model without its own value"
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
            className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm text-muted-foreground hover:bg-accent"
          >
            <span>
              Per model ({models.length})
              {customized > 0 ? ` · ${customized} set` : ""}
            </span>
            <Icon name={open ? "ChevronUp" : "ChevronDown"} className="size-4" />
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
  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("context_windows"), [rpc]),
  );
  useRealtime("changed", () => void reload());
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading providers…
      </Status>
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
      <p className="text-sm text-muted-foreground">
        The context window each provider uses in bb threads. Every model starts
        at the provider's own default; move a slider to change it, Reset to
        return to the default.
      </p>
      {supported.map((provider) => (
        <ProviderCard key={provider.id} provider={provider} save={save(provider.id)} />
      ))}
      {other.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Without a context window setting</h2>
          <List>
            {other.map((provider) => (
              <li key={provider.id} className="px-4 py-2 text-sm">
                {provider.name}
              </li>
            ))}
          </List>
        </section>
      ) : null}
    </div>
  );
}
