import { useCallback, useEffect, useState } from "react";
import { UrlLink, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { Result, Status, rpcContract } from "../server";
import { Findings, VerdictBadge } from "@/components/findings";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const REPO = "https://github.com/NVIDIA/SkillSpector";
const ORDER = { danger: 0, caution: 1, safe: 3 };
const rank = (item: Result) => (item.report ? ORDER[item.report.verdict] : 2);
const errorText = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

export function SettingsSection() {
  const rpc = useRpc<typeof rpcContract>();
  const [status, setStatus] = useState<Status | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const load = useCallback(async () => {
    try {
      const [nextStatus, nextResults] = await Promise.all([
        rpc.call("status"),
        rpc.call("results"),
      ]);
      setStatus(nextStatus);
      setResults(nextResults);
      setFailed(null);
    } catch (cause) {
      setFailed(errorText(cause));
    }
  }, [rpc]);
  useEffect(() => void load(), [load]);
  useRealtime("changed", () => void load());

  const call = async (method: "install" | "scan_all" | "check_updates") => {
    try {
      const next = await rpc.call(method);
      setStatus(next);
      if (method === "check_updates" && !next.updateAvailable) {
        toast.success("SkillSpector is up to date");
      }
    } catch (cause) {
      toast.error("SkillSpector", { description: errorText(cause) });
    }
  };

  if (status === null) {
    return (
      <p className="text-sm text-muted-foreground">{failed ?? "Loading…"}</p>
    );
  }
  const { engine, latest, working } = status;
  const sorted = [...results].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm">
              {engine ? `Scanner ${engine.version}` : "Scanner is not installed"}
            </div>
            <div className="text-xs text-muted-foreground">
              {working === "install"
                ? "Installing. This can take a few minutes."
                : status.updateAvailable && latest
                  ? `Version ${latest.version} is out`
                  : engine
                    ? latest
                      ? `Up to date · checked ${new Date(latest.checkedAt).toLocaleDateString("en", { dateStyle: "medium" })}`
                      : "Not checked for updates yet"
                    : "Takes about 250 MB in this plugin's own folder. Needs uv and git."}
              {" · "}
              <UrlLink
                href={status.updateAvailable && latest ? latest.url : REPO}
                className="hover:underline"
              >
                {status.updateAvailable ? "What's new" : "NVIDIA/SkillSpector"}
              </UrlLink>
            </div>
          </div>
          {engine && !status.updateAvailable ? (
            <Button
              variant="outline"
              size="sm"
              disabled={working !== null || checking}
              onClick={() => {
                setChecking(true);
                void call("check_updates").finally(() => setChecking(false));
              }}
            >
              {checking ? "Checking…" : "Check for updates"}
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={working !== null}
              onClick={() => void call("install")}
            >
              {working === "install"
                ? "Installing…"
                : engine
                  ? "Update"
                  : "Install scanner"}
            </Button>
          )}
        </div>
        {status.error ? (
          <p role="alert" className="mt-2 break-words text-xs text-destructive">
            {status.error}
          </p>
        ) : null}
      </div>

      {engine ? (
        <section>
          <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
            <h3 className="text-sm font-medium">Your skills</h3>
            <Button
              variant="outline"
              size="sm"
              disabled={working !== null}
              onClick={() => void call("scan_all")}
            >
              {working === "scan" ? "Scanning…" : "Scan all"}
            </Button>
          </div>
          {sorted.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              Scan the skills you already have. Nothing in them is run.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {sorted.map((item) => (
                <Row key={item.path} item={item} />
              ))}
            </ul>
          )}
        </section>
      ) : null}
      <p className="text-xs text-muted-foreground">
        A scan can raise false alarms, and Safe is no guarantee. Skill files stay
        on this machine; names and versions of packages a skill depends on are
        looked up at OSV.dev.
      </p>
    </div>
  );
}

function Row({ item }: { item: Result }) {
  const [open, setOpen] = useState(false);
  const { report } = item;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-sm"
      >
        <Icon
          name="ChevronRight"
          className={cn("size-3.5 shrink-0", open && "rotate-90")}
        />
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        {report ? (
          <>
            {report.total > 0 ? (
              <span className="text-xs text-muted-foreground">
                {report.total} {report.total === 1 ? "finding" : "findings"}
              </span>
            ) : null}
            <VerdictBadge verdict={report.verdict} />
          </>
        ) : (
          <span className="text-xs text-destructive">Not scanned</span>
        )}
      </button>
      {open ? (
        <div className="px-4 pb-3 pl-9">
          {report ? (
            <Findings report={report} />
          ) : (
            <p className="break-words text-xs text-destructive">{item.error}</p>
          )}
        </div>
      ) : null}
    </li>
  );
}
