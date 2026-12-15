import { useEffect, useState } from "react";
import {
  experimental_PermissionModePicker as PermissionModePicker,
  experimental_ProviderModelPicker as ProviderModelPicker,
  experimental_useProviders as useProviders,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import type {
  ExperimentalPermissionModePickerProps,
  ExperimentalProviderModelPickerValue,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { z } from "zod";
import { errorText, Filter } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  intervalCron,
  intervalText,
  LIMITS,
  parseInterval,
  unevenNote,
  validInterval,
} from "@/lib/interval";
import type { IntervalUnit } from "@/lib/interval";

const AUTOMATIONS = "automations";

// A script picks no model by itself. A script that starts agent threads reads
// its choice from these variables, and setting them marks it as one that does.
export const MODEL_ENV = {
  providerId: "BB_AUTOMATION_PROVIDER",
  model: "BB_AUTOMATION_MODEL",
  reasoningLevel: "BB_AUTOMATION_REASONING",
  serviceTier: "BB_AUTOMATION_SERVICE_TIER",
} as const;

/** The same for the permission mode of the threads a script starts. */
export const PERMISSION_ENV = "BB_AUTOMATION_PERMISSION_MODE";

export const triggerSchema = z.union([
  z.object({
    triggerType: z.literal("schedule"),
    cron: z.string(),
    timezone: z.string(),
  }),
  z.object({ triggerType: z.literal("once"), runAt: z.number() }),
]);

export const executionSchema = z.object({
  mode: z.enum(["agent", "script"]),
  providerId: z.string().optional(),
  model: z.string().optional(),
  reasoningLevel: z.string().optional(),
  serviceTier: z.string().optional(),
  permissionMode: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
});

type Trigger = z.infer<typeof triggerSchema>;
type Execution = z.infer<typeof executionSchema>;
type ModelValue = ExperimentalProviderModelPickerValue;
type PermissionMode = ExperimentalPermissionModePickerProps["value"];

const MODE_TEXT: Record<PermissionMode, string> = {
  "accept-edits": "Accept Edits",
  auto: "Approve for me",
  full: "Full Access",
};

/**
 * The stored mode when the provider has it, else auto, else accept-edits: full
 * access is never picked for the user. Null until the provider is known.
 */
function fitMode(
  stored: string | undefined,
  supported: readonly PermissionMode[] | undefined,
): PermissionMode | null {
  if (supported === undefined || supported.length === 0) return null;
  const kept = supported.find((mode) => mode === stored);
  if (kept !== undefined) return kept;
  return supported.includes("auto") ? "auto" : "accept-edits";
}

function storedMode(execution: Execution): string | undefined {
  return execution.mode === "agent"
    ? execution.permissionMode
    : execution.env?.[PERMISSION_ENV];
}

interface Target {
  id: string;
  projectId: string;
  name: string;
  trigger?: Trigger;
  execution?: Execution;
}

function modelOf(execution: Execution | undefined): ModelValue | null {
  if (execution === undefined) return null;
  if (execution.mode === "agent") {
    const { providerId, model, reasoningLevel, serviceTier } = execution;
    if (!providerId || !model) return null;
    return {
      providerId,
      model,
      reasoningLevel: reasoningLevel ?? "medium",
      ...(serviceTier ? { serviceTier } : {}),
    };
  }
  const env = execution.env ?? {};
  const providerId = env[MODEL_ENV.providerId];
  const model = env[MODEL_ENV.model];
  if (!providerId || !model) return null;
  const serviceTier = env[MODEL_ENV.serviceTier];
  return {
    providerId,
    model,
    reasoningLevel: env[MODEL_ENV.reasoningLevel] || "medium",
    ...(serviceTier ? { serviceTier } : {}),
  };
}

/** `mode` is null when the permission mode stays as it is. */
function modelPatch(
  execution: Execution,
  next: ModelValue,
  mode: PermissionMode | null,
) {
  if (execution.mode === "agent") {
    return {
      agent: {
        providerId: next.providerId,
        model: next.model,
        reasoningLevel: next.reasoningLevel,
        serviceTier: next.serviceTier ?? null,
        ...(mode ? { permissionMode: mode } : {}),
      },
    };
  }
  const env: Record<string, string> = { ...execution.env };
  env[MODEL_ENV.providerId] = next.providerId;
  env[MODEL_ENV.model] = next.model;
  env[MODEL_ENV.reasoningLevel] = next.reasoningLevel;
  if (next.serviceTier) env[MODEL_ENV.serviceTier] = next.serviceTier;
  else delete env[MODEL_ENV.serviceTier];
  if (mode) env[PERMISSION_ENV] = mode;
  return { script: { env } };
}

function modePatch(execution: Execution, mode: PermissionMode) {
  return execution.mode === "agent"
    ? { agent: { permissionMode: mode } }
    : { script: { env: { ...execution.env, [PERMISSION_ENV]: mode } } };
}

function localTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** Model, permissions and interval of one automation, saved straight to Automations. */
export function AutomationSettings({
  automation,
  onSaved,
}: {
  automation: Target;
  onSaved: () => Promise<void>;
}) {
  const sdk = useSdk();
  const [saving, setSaving] = useState(false);

  const save = async (patch: object, failure: string, done: string) => {
    setSaving(true);
    try {
      await sdk.plugins.callRpc({
        pluginId: AUTOMATIONS,
        method: "automations_update",
        input: {
          projectId: automation.projectId,
          automationId: automation.id,
          ...patch,
        },
        outputSchema: z.unknown(),
      });
      toast.success(done);
      await onSaved();
      return true;
    } catch (cause) {
      toast.error(failure, { description: errorText(cause) });
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
      <ModelControl automation={automation} saving={saving} save={save} />
      <IntervalControl automation={automation} saving={saving} save={save} />
    </div>
  );
}

type Save = (patch: object, failure: string, done: string) => Promise<boolean>;

function ModelControl({
  automation,
  saving,
  save,
}: {
  automation: Target;
  saving: boolean;
  save: Save;
}) {
  const stored = modelOf(automation.execution);
  // Shows the pick at once; the list catches up after the save.
  const [shown, setShown] = useState(stored);
  const storedKey = JSON.stringify(stored);
  useEffect(() => setShown(stored), [storedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const { providers } = useProviders();
  const modesOf = (providerId: string) =>
    providers.find((provider) => provider.id === providerId)?.capabilities
      .permissionModes;
  const execution = automation.execution;
  const savedMode = execution ? storedMode(execution) : undefined;
  const [pickedMode, setPickedMode] = useState(savedMode);
  useEffect(() => setPickedMode(savedMode), [savedMode]);
  if (execution === undefined || shown === null) return null;

  const change = async (next: ModelValue) => {
    if (JSON.stringify(next) === JSON.stringify(shown)) return;
    const previous = shown;
    const previousMode = pickedMode;
    // Another provider may not have the current mode; change both at once.
    const fitted = fitMode(pickedMode, modesOf(next.providerId));
    const before = fitMode(pickedMode, modesOf(previous.providerId));
    const nextMode = next.providerId === previous.providerId ? null : fitted;
    setShown(next);
    if (nextMode) setPickedMode(nextMode);
    const saved = await save(
      modelPatch(execution, next, nextMode),
      `Could not change the model of ${automation.name}`,
      nextMode && nextMode !== before
        ? `${automation.name}: model changed, permissions are now ${MODE_TEXT[nextMode]}`
        : `${automation.name}: model changed`,
    );
    if (!saved) {
      setShown(previous);
      setPickedMode(previousMode);
    }
  };

  const mode = fitMode(pickedMode, modesOf(shown.providerId));
  const changeMode = async (next: PermissionMode) => {
    if (next === mode) return;
    const previous = pickedMode;
    setPickedMode(next);
    const saved = await save(
      modePatch(execution, next),
      `Could not change the permissions of ${automation.name}`,
      `${automation.name}: permissions are now ${MODE_TEXT[next]}`,
    );
    if (!saved) setPickedMode(previous);
  };

  const routing = {
    kind: "project",
    projectId: automation.projectId,
  } as const;
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">Model</span>
        <ProviderModelPicker
          value={shown}
          onChange={(next) => void change(next)}
          routing={routing}
          disabled={saving}
        />
      </div>
      {mode === null ? null : (
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Permissions</span>
          <PermissionModePicker
            providerId={shown.providerId}
            value={mode}
            onChange={(next) => void changeMode(next)}
            routing={routing}
            align="start"
            disabled={saving}
          />
        </div>
      )}
    </>
  );
}

function IntervalControl({
  automation,
  saving,
  save,
}: {
  automation: Target;
  saving: boolean;
  save: Save;
}) {
  const trigger = automation.trigger;
  const cron = trigger?.triggerType === "schedule" ? trigger.cron : "";
  const current = cron ? parseInterval(cron) : null;
  const [every, setEvery] = useState(current ? String(current.every) : "");
  const [unit, setUnit] = useState<IntervalUnit>(current?.unit ?? "hours");
  useEffect(() => {
    setEvery(current ? String(current.every) : "");
    setUnit(current?.unit ?? "hours");
  }, [cron]); // eslint-disable-line react-hooks/exhaustive-deps

  if (trigger === undefined) return null;

  const draft = { every: Number(every), unit };
  const valid = every.trim() !== "" && validInterval(draft);
  const nextCron = valid ? intervalCron(draft, cron) : null;
  const changed = nextCron !== null && nextCron !== cron;
  const note = valid ? unevenNote(draft) : null;

  const submit = async () => {
    if (!changed || nextCron === null) return;
    await save(
      {
        trigger: {
          triggerType: "schedule",
          cron: nextCron,
          timezone:
            trigger.triggerType === "schedule"
              ? trigger.timezone
              : localTimezone(),
        },
      },
      `Could not change how often ${automation.name} runs`,
      `${automation.name}: runs ${intervalText(draft)}`,
    );
  };

  return (
    <div className="flex flex-col gap-1">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <span className="text-xs text-muted-foreground">Every</span>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={LIMITS[unit]}
          step={1}
          value={every}
          placeholder={current ? undefined : "—"}
          aria-label={`How often ${automation.name} runs`}
          aria-invalid={every.trim() !== "" && !valid}
          disabled={saving}
          onChange={(event) => setEvery(event.target.value)}
          className="h-8 w-16 text-xs"
        />
        <Filter
          label="Unit"
          options={[
            { value: "minutes", label: "min" },
            { value: "hours", label: "hours" },
          ]}
          value={unit}
          onChange={setUnit}
        />
        {changed ? (
          <Button type="submit" size="sm" disabled={saving}>
            Save
          </Button>
        ) : null}
      </form>
      {trigger.triggerType === "schedule" && current === null ? (
        <span className="text-xs text-muted-foreground">
          Now on its own schedule: <code>{trigger.cron}</code>
        </span>
      ) : null}
      {trigger.triggerType === "once" ? (
        <span className="text-xs text-muted-foreground">
          Now runs once. Saving an interval makes it repeat.
        </span>
      ) : null}
      {every.trim() !== "" && !valid ? (
        <span className="text-xs text-destructive">
          From 1 to {LIMITS[unit]} {unit}.
        </span>
      ) : null}
      {changed && note ? (
        <span className="text-xs text-muted-foreground">{note}</span>
      ) : null}
    </div>
  );
}
