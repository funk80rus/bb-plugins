import { useCallback, useState, type ReactNode } from "react";
import { useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import { Filter, List, Status, useAction, useLoad } from "@/components/shared";
import { SkillChanges } from "@/components/skill-changes";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Skill } from "@/lib/load-skills";
import { canSwitchSkill } from "@/lib/setup";
import type { Version } from "@/lib/skill-store";
import type { DisabledSkill } from "@/lib/skill-switch";
import { countTokens } from "@/lib/tokens";
import { formatHomePathForDisplay } from "@/lib/utils";

const TABS = [
  { value: "text", label: "Instructions" },
  { value: "versions", label: "Versions" },
] as const;

/** A skill's instructions, and for the user's own skills its saved versions. */
export function SkillDialog({
  skill,
  onClose,
  onSaved,
  facts,
  actions,
}: {
  skill: Skill | DisabledSkill;
  onClose: () => void;
  onSaved: () => Promise<void>;
  /** A short line about the skill, such as its cost. */
  facts?: ReactNode;
  /** Buttons for the skill, such as favorite or trash. */
  actions?: ReactNode;
}) {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const { busy, run } = useAction();
  const [tab, setTab] = useState<"text" | "versions">("text");
  const [draft, setDraft] = useState<string | null>(null);
  const editable = !("id" in skill) || canSwitchSkill(skill);
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      if (!("id" in skill) || editable) {
        return rpc.call("read_skill", { filePath: skill.filePath });
      }
      const { content } = await sdk.skills.getContent({
        projectId: skill.projectId,
        environmentId: null,
        skillId: skill.id,
        path: "SKILL.md",
      });
      return { content, revision: "" };
    }, [sdk, rpc, skill, editable]),
  );
  const text = draft ?? data?.content ?? "";
  const dirty = draft !== null && draft !== data?.content;
  const finish = async (message: string) => {
    toast.success(message);
    onClose();
    await onSaved();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open || busy !== null) return;
        if (dirty && !window.confirm("Discard your changes?")) return;
        onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{skill.name}</DialogTitle>
          <DialogDescription>
            {skill.description || "No description."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1 text-xs text-muted-foreground">
          {facts ? <div>{facts}</div> : null}
          <div className="break-all">
            {formatHomePathForDisplay(skill.filePath)}
            {editable ? "" : " (read-only)"}
          </div>
        </div>
        {actions ? <div className="-ml-2 flex flex-wrap gap-1">{actions}</div> : null}
        {editable ? (
          <Filter label="View" options={TABS} value={tab} onChange={setTab} />
        ) : null}
        {tab === "versions" ? (
          <Versions
            filePath={skill.filePath}
            busy={busy !== null}
            onRestore={(version) =>
              void run("restore", "Could not restore the version", async () => {
                if (dirty && !window.confirm("Discard your changes?")) return;
                await rpc.call("restore_skill_version", {
                  filePath: skill.filePath,
                  id: version.id,
                });
                await finish(`${skill.name} restored`);
              })
            }
          />
        ) : data === null ? (
          <Status error={error} onRetry={() => void reload()}>
            Loading skill…
          </Status>
        ) : (
          <textarea
            aria-label={`${skill.name} SKILL.md`}
            readOnly={!editable}
            value={text}
            onChange={(event) => setDraft(event.target.value)}
            spellCheck={false}
            className="h-[45vh] w-full resize-none rounded-md border border-input bg-transparent p-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        )}
        {tab === "text" && data !== null ? (
          <DialogFooter className="items-center">
            <span className="text-xs text-muted-foreground sm:mr-auto">
              ~{countTokens(text).toLocaleString("en")} tokens when an agent uses
              it
            </span>
            {editable ? (
              <Button
                disabled={!dirty || busy !== null}
                onClick={() =>
                  void run("save", "Could not save the skill", async () => {
                    await rpc.call("save_skill", {
                      filePath: skill.filePath,
                      content: text,
                      revision: data.revision,
                    });
                    await finish("Skill saved");
                  })
                }
              >
                Save
              </Button>
            ) : null}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Versions({
  filePath,
  busy,
  onRestore,
}: {
  filePath: string;
  busy: boolean;
  onRestore: (version: Version) => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [opened, setOpened] = useState<Version | null>(null);
  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("skill_versions", { filePath }), [rpc, filePath]),
  );
  const time = (version: Version) =>
    new Date(version.createdAt).toLocaleString("en", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  if (opened !== null) {
    return (
      <>
        <p className="text-xs text-muted-foreground">
          What restoring the copy from {time(opened)} changes. The current copy
          is saved first.
        </p>
        <VersionChanges filePath={filePath} id={opened.id} />
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setOpened(null)}
          >
            Back
          </Button>
          <Button disabled={busy} onClick={() => onRestore(opened)}>
            Restore
          </Button>
        </DialogFooter>
      </>
    );
  }
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading versions…
      </Status>
    );
  }
  if (data.length === 0) {
    return (
      <Status>
        No versions yet. My BB saves one before each edit and update.
      </Status>
    );
  }
  return (
    <div className="max-h-[55vh] overflow-y-auto">
      <List>
        {data.map((version) => (
          <li key={version.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm">{time(version)}</div>
              <p className="text-xs text-muted-foreground">{version.reason}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Compare with ${time(version)}`}
              onClick={() => setOpened(version)}
            >
              Compare
            </Button>
          </li>
        ))}
      </List>
    </div>
  );
}

function VersionChanges({ filePath, id }: { filePath: string; id: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const { data, error, reload } = useLoad(
    useCallback(
      () => rpc.call("diff_skill_version", { filePath, id }),
      [rpc, filePath, id],
    ),
  );
  return data === null ? (
    <Status error={error} onRetry={() => void reload()}>
      Comparing…
    </Status>
  ) : (
    <SkillChanges changes={data} />
  );
}
