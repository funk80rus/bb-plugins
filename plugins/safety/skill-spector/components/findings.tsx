import type { Report } from "@/lib/report";
import { cn } from "@/lib/utils";

export const VERDICTS = {
  safe: { label: "Safe", className: "bg-primary/15 text-primary" },
  caution: { label: "Check first", className: "bg-secondary text-foreground" },
  danger: { label: "Risky", className: "bg-destructive/15 text-destructive" },
} as const;

export function VerdictBadge({ verdict }: { verdict: Report["verdict"] }) {
  const { label, className } = VERDICTS[verdict];
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
        className,
      )}
    >
      {label}
    </span>
  );
}

/** What the scanner found, worst first. The text comes from the skill. */
export function Findings({ report }: { report: Report }) {
  return (
    <div className="space-y-2 text-xs">
      {report.complete ? null : (
        <p className="text-muted-foreground">
          Some files could not be checked in full.
        </p>
      )}
      {report.findings.length === 0 ? (
        <p className="text-muted-foreground">Nothing suspicious found.</p>
      ) : (
        <ul className="max-h-72 space-y-3 overflow-y-auto">
          {report.findings.map((item, index) => (
            <li key={index} className="min-w-0">
              <div className="flex flex-wrap gap-x-2">
                <span
                  className={cn(
                    "font-medium",
                    (item.severity === "HIGH" || item.severity === "CRITICAL") &&
                      "text-destructive",
                  )}
                >
                  {item.severity.toLowerCase()}
                </span>
                <span className="text-foreground">{item.title}</span>
                <span className="break-all font-mono text-muted-foreground">
                  {item.file}
                  {item.line === null ? "" : `:${item.line}`}
                </span>
              </div>
              {item.match ? (
                <p className="mt-0.5 line-clamp-2 break-all font-mono text-muted-foreground">
                  {item.match}
                </p>
              ) : null}
              <p className="mt-0.5 break-words text-muted-foreground">
                {item.explanation}
              </p>
            </li>
          ))}
        </ul>
      )}
      {report.total > report.findings.length ? (
        <p className="text-muted-foreground">
          And {report.total - report.findings.length} more.
        </p>
      ) : null}
    </div>
  );
}
