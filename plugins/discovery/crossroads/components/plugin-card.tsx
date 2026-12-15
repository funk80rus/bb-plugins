import { useEffect, useState, type ReactNode } from "react";
import { Markdown, UrlLink, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { InstallPlan, PluginDto } from "../server";
import { CheckIcon, CopyIcon, DownloadIcon, StarIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { PANEL, timeAgo, useCrossroadsRpc } from "@/lib/hooks";
import { cn } from "@/lib/utils";

export function PluginIcon({ plugin, className }: { plugin: PluginDto; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div
      className={cn(
        "flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40 text-foreground",
        className,
      )}
    >
      {plugin.iconSrc && !broken ? (
        <img src={plugin.iconSrc} alt="" className="size-6 object-contain" onError={() => setBroken(true)} />
      ) : (
        <Icon name={plugin.icon ?? "Puzzle"} className="size-5" />
      )}
    </div>
  );
}

export function Avatar({ src, login, className }: { src: string; login: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  return broken ? (
    <span
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold uppercase text-muted-foreground",
        className,
      )}
      aria-hidden
    >
      {login.slice(0, 1)}
    </span>
  ) : (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setBroken(true)}
      className={cn("size-5 shrink-0 rounded-full bg-muted object-cover", className)}
    />
  );
}

const STATUS: Record<PluginDto["status"], { label: string; hint: string; className: string }> = {
  listed: {
    label: "In store",
    hint: "Listed in the bb plugin store",
    className: "border-border text-muted-foreground",
  },
  unreleased: {
    label: "Work in progress",
    hint: "Has the bb-plugin topic but no release tag yet, so it is not in the store",
    className: "border-amber-500/40 text-amber-600 dark:text-amber-400",
  },
  unlisted: {
    label: "Not listed",
    hint: "The store's crawler skipped it",
    className: "border-border text-muted-foreground",
  },
  repo: {
    label: "GitHub only",
    hint: "Found on GitHub; the store has not seen it yet",
    className: "border-sky-500/40 text-sky-600 dark:text-sky-400",
  },
};

export function Badge({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[11px] font-medium",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadges({ plugin }: { plugin: PluginDto }) {
  const status = STATUS[plugin.status];
  return (
    <>
      <Badge className={status.className} title={plugin.reason ? `${status.hint} (${plugin.reason})` : status.hint}>
        {status.label}
      </Badge>
      {plugin.private ? <Badge className="border-border text-muted-foreground">Private</Badge> : null}
      {plugin.installed ? (
        plugin.updateAvailable ? (
          <Badge className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400" title={`You have v${plugin.installed.version}`}>
            Update v{plugin.version}
          </Badge>
        ) : (
          <Badge className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
            <CheckIcon className="size-3" />
            Installed
          </Badge>
        )
      ) : null}
    </>
  );
}

export function StarButton({ plugin, className }: { plugin: PluginDto; className?: string }) {
  const rpc = useCrossroadsRpc();
  const [starred, setStarred] = useState(plugin.starred);
  useEffect(() => setStarred(plugin.starred), [plugin.starred]);
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("size-8", starred ? "text-amber-500 hover:text-amber-500" : "text-muted-foreground", className)}
      aria-pressed={starred}
      aria-label={starred ? `Unstar ${plugin.name}` : `Star ${plugin.name}`}
      onClick={(event) => {
        event.stopPropagation();
        const next = !starred;
        setStarred(next);
        rpc.call(next ? "star" : "unstar", { key: plugin.key }).catch((cause: unknown) => {
          setStarred(!next);
          toast.error(cause instanceof Error ? cause.message : String(cause));
        });
      }}
    >
      <StarIcon filled={starred} className="size-4" />
    </Button>
  );
}

function GithubButton({ plugin }: { plugin: PluginDto }) {
  if (!plugin.repoUrl) return null;
  return (
    <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" asChild>
      <UrlLink
        href={plugin.repoUrl}
        title="Open on GitHub"
        aria-label={`Open ${plugin.name} on GitHub`}
        onClick={(event) => event.stopPropagation()}
      >
        <Icon name="GithubLogo" className="size-4" />
      </UrlLink>
    </Button>
  );
}

function InstallButton({ plugin, onInstall }: { plugin: PluginDto; onInstall: () => void }) {
  if (plugin.installed && !plugin.updateAvailable) return null;
  if (plugin.installed && plugin.updateAvailable) {
    return (
      <Button size="sm" variant="outline" className="h-8" onClick={(e) => (e.stopPropagation(), onInstall())}>
        <DownloadIcon className="size-3.5" />
        Update
      </Button>
    );
  }
  return (
    <Button size="sm" variant="outline" className="h-8" onClick={(e) => (e.stopPropagation(), onInstall())}>
      <DownloadIcon className="size-3.5" />
      Install
    </Button>
  );
}

export function AuthorLink({ plugin, avatar }: { plugin: PluginDto; avatar?: boolean }) {
  const navigate = useBbNavigate();
  const login = plugin.people[0] ?? plugin.author ?? plugin.owner;
  if (!login) return null;
  return (
    <button
      type="button"
      className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 truncate text-xs text-muted-foreground hover:text-foreground"
      onClick={(event) => {
        event.stopPropagation();
        navigate.toPluginPanel(PANEL, { subPath: `u/${login}` });
      }}
    >
      {avatar ? (
        <Avatar
          src={`/api/v1/plugins/crossroads/http/img?u=${encodeURIComponent(`https://github.com/${login}.png?size=96`)}`}
          login={login}
          className="size-4"
        />
      ) : null}
      {login}
    </button>
  );
}

/** A plugin as a card: the grid on person, plugins and starred pages. */
export function PluginCard({ plugin, showAuthor = true }: { plugin: PluginDto; showAuthor?: boolean }) {
  const [details, setDetails] = useState(false);
  const [installing, setInstalling] = useState(false);
  const date = Math.max(plugin.publishedAt ?? 0, plugin.pushedAt ?? 0) || null;
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setDetails(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") setDetails(true);
        }}
        className="group flex min-w-0 cursor-pointer flex-col gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-start gap-3">
          <PluginIcon plugin={plugin} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-sm font-semibold text-foreground">{plugin.name}</span>
              {plugin.version ? (
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">v{plugin.version}</span>
              ) : null}
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-2">
              {showAuthor ? <AuthorLink plugin={plugin} /> : null}
              {date ? <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(date)}</span> : null}
            </div>
          </div>
          <StarButton plugin={plugin} className="-mr-2 -mt-1" />
        </div>
        <p className="line-clamp-3 min-h-[3.75em] text-[13px] leading-[1.25rem] text-muted-foreground">
          {plugin.description ?? "No description yet."}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-1.5">
          <StatusBadges plugin={plugin} />
          <span className="flex-1" />
          <GithubButton plugin={plugin} />
          <InstallButton plugin={plugin} onInstall={() => setInstalling(true)} />
        </div>
      </div>
      <PluginDetailsDialog
        plugin={plugin}
        open={details}
        onOpenChange={setDetails}
        onInstall={() => {
          setDetails(false);
          setInstalling(true);
        }}
      />
      <InstallDialog plugin={plugin} open={installing} onOpenChange={setInstalling} />
    </>
  );
}

/** One row in the feed: smaller than a card, same actions. */
export function PluginRow({ plugin }: { plugin: PluginDto }) {
  const [details, setDetails] = useState(false);
  const [installing, setInstalling] = useState(false);
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setDetails(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") setDetails(true);
        }}
        className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PluginIcon plugin={plugin} className="size-9" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] text-muted-foreground">{plugin.description ?? "No description yet."}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <StatusBadges plugin={plugin} />
          </div>
        </div>
        <StarButton plugin={plugin} />
        <GithubButton plugin={plugin} />
        <InstallButton plugin={plugin} onInstall={() => setInstalling(true)} />
      </div>
      <PluginDetailsDialog
        plugin={plugin}
        open={details}
        onOpenChange={setDetails}
        onInstall={() => {
          setDetails(false);
          setInstalling(true);
        }}
      />
      <InstallDialog plugin={plugin} open={installing} onOpenChange={setInstalling} />
    </>
  );
}

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 truncate font-mono text-xs">{command}</code>
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label="Copy command"
        onClick={() => {
          void navigator.clipboard.writeText(command).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      </Button>
    </div>
  );
}

export function PluginDetailsDialog({
  plugin,
  open,
  onOpenChange,
  onInstall,
}: {
  plugin: PluginDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInstall: () => void;
}) {
  const command =
    plugin.status === "listed" && plugin.entryId
      ? `bb plugin install ${plugin.entryId}`
      : plugin.repoUrl
        ? `bb plugin install ${plugin.repoUrl.replace(/\/tree\/HEAD\/.*$/, "")}`
        : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <PluginIcon plugin={plugin} className="size-12" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="flex items-baseline gap-2">
                {plugin.name}
                {plugin.version ? (
                  <span className="font-mono text-xs font-normal text-muted-foreground">v{plugin.version}</span>
                ) : null}
              </DialogTitle>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <AuthorLink plugin={plugin} avatar />
                {plugin.category ? <span className="text-xs text-muted-foreground">· {plugin.category}</span> : null}
              </div>
            </div>
            <StarButton plugin={plugin} />
          </div>
          <DialogDescription className="pt-2 text-sm">{plugin.description ?? "No description yet."}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadges plugin={plugin} />
          {plugin.publishedAt ? (
            <span className="text-xs text-muted-foreground">In the store since {new Date(plugin.publishedAt).toLocaleDateString()}</span>
          ) : null}
          {plugin.pushedAt ? <span className="text-xs text-muted-foreground">· last push {timeAgo(plugin.pushedAt)}</span> : null}
        </div>
        {plugin.screenshots.length ? (
          <div className="flex snap-x gap-2 overflow-x-auto pb-1">
            {plugin.screenshots.map((src) => (
              <img
                key={src}
                src={src}
                alt=""
                loading="lazy"
                className="h-44 shrink-0 snap-start rounded-lg border border-border object-cover"
              />
            ))}
          </div>
        ) : null}
        {plugin.overview ? (
          <div className="rounded-lg border border-border bg-muted/20 p-3 text-[13px]">
            <Markdown content={plugin.overview} />
          </div>
        ) : null}
        {command ? <CopyCommand command={command} /> : null}
        <DialogFooter className="gap-2">
          {plugin.repoUrl ? (
            <Button variant="ghost" asChild>
              <UrlLink href={plugin.repoUrl}>
                <Icon name="GithubLogo" className="size-4" />
                GitHub
              </UrlLink>
            </Button>
          ) : null}
          {!plugin.installed || plugin.updateAvailable ? (
            <Button onClick={onInstall}>
              <DownloadIcon className="size-4" />
              {plugin.installed ? `Update to v${plugin.version}` : "Install"}
            </Button>
          ) : (
            <Button variant="outline" disabled>
              <CheckIcon className="size-4" />
              Installed v{plugin.installed.version}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const DONE = new Set(["succeeded", "failed", "cancelled", "canceled"]);

/** Shows exactly what bb will install, then installs through bb's pipeline. */
export function InstallDialog({
  plugin,
  open,
  onOpenChange,
}: {
  plugin: PluginDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const rpc = useCrossroadsRpc();
  const [plan, setPlan] = useState<InstallPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<{ id: string; state: string; error: string | null } | null>(null);

  useEffect(() => {
    if (!open) return;
    setPlan(null);
    setError(null);
    setJob(null);
    let current = true;
    rpc.call("installPlan", { key: plugin.key }).then(
      (next) => current && setPlan(next),
      (cause: unknown) => current && setError(cause instanceof Error ? cause.message : String(cause)),
    );
    return () => {
      current = false;
    };
  }, [open, plugin.key, rpc]);

  useEffect(() => {
    if (!job || DONE.has(job.state)) return;
    const timer = setTimeout(() => {
      rpc.call("job", { id: job.id }).then(
        (next) => {
          setJob(next);
          if (next.state === "succeeded") toast.success(`${plugin.name} is installed`);
        },
        (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
      );
    }, 1200);
    return () => clearTimeout(timer);
  }, [job, plugin.name, rpc]);

  const start = () => {
    if (!plan) return;
    setError(null);
    rpc.call("install", { key: plugin.key, commit: plan.commit }).then(
      (next) => {
        setJob(next);
        if (next.state === "succeeded") toast.success(`${plugin.name} is up to date`);
      },
      (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  };

  const busy = job !== null && !DONE.has(job.state);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {plugin.installed ? "Update" : "Install"} {plugin.name}?
          </DialogTitle>
          <DialogDescription>bb installs it the same way as from the plugin store.</DialogDescription>
        </DialogHeader>
        {plan ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border border-border bg-muted/30 p-3 text-xs">
            <dt className="text-muted-foreground">Author</dt>
            <dd className="truncate">{plan.author ?? "—"}</dd>
            <dt className="text-muted-foreground">Source</dt>
            <dd className="break-all font-mono">{plan.source}</dd>
            {plan.release ? (
              <>
                <dt className="text-muted-foreground">Release</dt>
                <dd className="font-mono">{plan.release}</dd>
              </>
            ) : null}
            {plan.commit ? (
              <>
                <dt className="text-muted-foreground">Commit</dt>
                <dd className="truncate font-mono">{plan.commit.slice(0, 12)}</dd>
              </>
            ) : null}
          </dl>
        ) : error ? null : (
          <p className="text-sm text-muted-foreground">Resolving the source…</p>
        )}
        {plan?.warning ? <p className="text-xs text-muted-foreground">{plan.warning}</p> : null}
        {plan && !plan.compatible ? (
          <p className="text-sm text-destructive">{plan.incompatibleReason ?? "Not compatible with this bb."}</p>
        ) : null}
        {job ? (
          <p className={cn("text-sm", job.state === "failed" ? "text-destructive" : "text-muted-foreground")}>
            {job.state === "succeeded"
              ? "Installed. It is running now."
              : job.state === "failed"
                ? `Install failed: ${job.error ?? "unknown error"}`
                : `Installing… (${job.state})`}
          </p>
        ) : null}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            {job?.state === "succeeded" ? "Close" : "Cancel"}
          </Button>
          {job?.state !== "succeeded" ? (
            <Button disabled={!plan || !plan.compatible || busy} onClick={start}>
              <DownloadIcon className="size-4" />
              {busy ? "Installing…" : plugin.installed ? "Update" : "Install"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
