import { useState } from "react";
import { experimental_Diff as Diff } from "@get-bb/plugin-sdk/app";
import { Status } from "@/components/shared";
import { Icon } from "@/components/ui/icon";
import type { FileChange } from "@/lib/skill-files";
import { cn } from "@/lib/utils";

/** The files an install, update or rollback changes, each with its diff. */
export function SkillChanges({ changes }: { changes: FileChange[] }) {
  if (changes.length === 0) return <Status>No differences.</Status>;
  return (
    <ul className="max-h-[55vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
      {changes.map((change, index) => (
        <FileRow key={change.path} change={change} startsOpen={index === 0} />
      ))}
    </ul>
  );
}

function FileRow({
  change: { path, status, executable, patch },
  startsOpen,
}: {
  change: FileChange;
  startsOpen: boolean;
}) {
  const [open, setOpen] = useState(startsOpen);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs"
      >
        <Icon
          name="ChevronRight"
          className={cn("size-3.5 shrink-0", open && "rotate-90")}
        />
        <span className="min-w-0 flex-1 break-all font-mono">{path}</span>
        <span className="shrink-0 text-muted-foreground">
          {executable ? "can run · " : ""}
          {status}
        </span>
      </button>
      {!open ? null : patch ? (
        <Diff patch={patch} path={path} overflow="wrap" />
      ) : (
        <p className="px-3 pb-3 text-xs text-muted-foreground">
          {patch === "" ? "The text is the same." : "No preview for this file."}
        </p>
      )}
    </li>
  );
}
