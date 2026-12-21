import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Loads on mount and on reload(); keeps the last data while refetching. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await load();
      if (request !== latest.current) return;
      setData(next);
      setError(null);
    } catch (cause) {
      if (request === latest.current) setError(errorText(cause));
    }
  }, [load]);
  useEffect(() => {
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload]);
  return { data, error, reload };
}

/** Runs one action at a time and reports a failure as a toast. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, failure: string, work: () => Promise<void>) => {
    if (busy !== null) return;
    setBusy(key);
    try {
      await work();
    } catch (cause) {
      toast.error(failure, { description: errorText(cause) });
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-sm font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {children}
    </ul>
  );
}

export function Status({
  error,
  onRetry,
  children,
}: {
  error?: string | null;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      role={error ? "alert" : "status"}
      className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground"
    >
      {error ?? children}
      {error && onRetry ? (
        <div className="mt-3">
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50",
        checked ? "bg-foreground" : "bg-input",
      )}
    >
      <span
        className={cn(
          "absolute left-0.5 top-0.5 size-4 rounded-full bg-background transition-transform",
          checked && "translate-x-4",
        )}
      />
    </button>
  );
}

/** A one-line note under an item: why it is here, what it is for. */
export function Note({
  text,
  itemName,
  onSave,
}: {
  text: string;
  itemName: string;
  onSave: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, run } = useAction();
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(text)}
        aria-label={`${text ? "Edit" : "Add"} note for ${itemName}`}
        className={cn(
          "mt-1 block max-w-full cursor-pointer break-words text-left text-xs hover:underline",
          text ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {text || "Add note"}
      </button>
    );
  }
  return (
    <form
      className="mt-2 flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void run("save", "Could not save the note", async () => {
          await onSave(draft.trim());
          setDraft(null);
        });
      }}
    >
      <Input
        autoFocus
        maxLength={500}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setDraft(null);
        }}
        aria-label={`Note for ${itemName}`}
        placeholder="Why you added it"
        className="h-8 text-xs"
      />
      <Button type="submit" size="sm" disabled={busy !== null}>
        Save
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => setDraft(null)}
      >
        Cancel
      </Button>
    </form>
  );
}

/** Opens a new thread with a prompt the user finishes and sends. */
export function AskAgent({ label, prompt }: { label: string; prompt: string }) {
  const navigate = useBbNavigate();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() =>
        navigate.toCompose({ initialPrompt: prompt, focusPrompt: true })
      }
    >
      <Icon name="Plus" className="size-4" />
      {label}
    </Button>
  );
}

/** One choice out of a few, as a row of toggle buttons. */
export function Filter<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap gap-1">
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

/** A plugin's mark: an image, a shape in the text color, or a bb icon. */
export function PluginIcon({
  icon,
  shapeUrl,
  imageUrl,
}: {
  icon: string | null;
  shapeUrl?: string | null;
  imageUrl?: string | null;
}) {
  return (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border"
    >
      {imageUrl ? (
        <img src={imageUrl} alt="" className="size-4 object-contain" />
      ) : shapeUrl ? (
        <span
          className="size-4 bg-current"
          style={{
            mask: `url("${shapeUrl}") center / contain no-repeat`,
            WebkitMask: `url("${shapeUrl}") center / contain no-repeat`,
          }}
        />
      ) : (
        <Icon name={icon ?? "Zap"} className="size-4" />
      )}
    </span>
  );
}

export function SearchInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={label}
      aria-label={label}
      className="h-8 min-w-48 flex-1"
    />
  );
}

export const compactNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
