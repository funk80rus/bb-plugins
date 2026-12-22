import { useCallback, useState, type ReactNode } from "react";
import { useRealtime, useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import { Filter, List, Status, useAction, useLoad } from "@/components/shared";
import { InstalledSkillCheck } from "@/components/skill-check";
import { SkillChanges } from "@/components/skill-changes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import type { ListedVersion, Version } from "@/lib/skill-store";
import type { DisabledSkill } from "@/lib/skill-switch";
import { countTokens } from "@/lib/tokens";
import { formatHomePathForDisplay } from "@/lib/utils";

const TABS = [
  { value: "text", label: "Instructions" },
  { value: "versions", label: "Versions" },
] as const;
const SECURITY = { value: "security", label: "Security" } as const;
type Tab = (typeof TABS)[number]["value"] | "security";

/** A skill's instructions, and for the user's own skills its saved versions. */
export function SkillDialog({
  skill,
  onClose,
  onSaved,
  facts,
  actions,
  control,
}: {
  skill: Skill | DisabledSkill;
  onClose: () => void;
  onSaved: () => Promise<void>;
  /** A short line about the skill, such as its cost. */
  facts?: ReactNode;
  /** Buttons for the skill, such as favorite or trash. */
  actions?: ReactNode;
  /** A setting row shown above the text, such as automatic use. */
  control?: ReactNode;
}) {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const { busy, run } = useAction();
  const [tab, setTab] = useState<Tab>("text");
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
  const { data: scannerOn } = useLoad(
    useCallback(() => rpc.call("scanner_on"), [rpc]),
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
        {control}
        {actions ? <div className="-ml-2 flex flex-wrap gap-1">{actions}</div> : null}
        {editable ? (
          <Filter<Tab>
            label="View"
            options={scannerOn ? [...TABS, SECURITY] : TABS}
            value={tab}
            onChange={setTab}
          />
        ) : null}
        {tab === "security" ? (
          <InstalledSkillCheck filePath={skill.filePath} />
        ) : tab === "versions" ? (
          <Versions
            filePath={skill.filePath}
            name={skill.name}
            busy={busy !== null}
            run={run}
            canLeave={() => !dirty || window.confirm("Discard your changes?")}
            onSwitched={async () => {
              setDraft(null);
              await onSaved();
            }}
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

const time = (version: Version) =>
  new Date(version.createdAt).toLocaleString("en", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const titleOf = (version: ListedVersion) => version.title ?? time(version);

function ActiveBadge() {
  return (
    <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
      Active
    </span>
  );
}

/**
 * The skill's saved versions; one is active, which is the one agents run.
 * Switching keeps the folder and the command, and puts that version's files
 * there; the files there now are saved first, so one can switch back.
 */
function Versions({
  filePath,
  name,
  busy,
  run,
  canLeave,
  onSwitched,
}: {
  filePath: string;
  name: string;
  busy: boolean;
  run: ReturnType<typeof useAction>["run"];
  /** Asks before unsaved edits of the text are dropped. */
  canLeave: () => boolean;
  onSwitched: () => Promise<void>;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [opened, setOpened] = useState<ListedVersion | null>(null);
  /** id null: naming the files agents run now, which saves them. */
  const [naming, setNaming] = useState<{ id: string | null; text: string } | null>(
    null,
  );
  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("skill_versions", { filePath }), [rpc, filePath]),
  );
  useRealtime("changed", () => void reload());
  const use = (version: ListedVersion) =>
    void run("switch", "Could not switch the version", async () => {
      if (!canLeave()) return;
      await rpc.call("switch_skill_version", { filePath, id: version.id });
      toast.success(`${name}: ${titleOf(version)} is active`);
      setOpened(null);
      await onSwitched();
      await reload();
    });
  const submitName = () => {
    if (naming === null) return;
    const label = naming.text.trim() === "" ? null : naming.text.trim();
    void run("name", "Could not name the version", async () => {
      if (naming.id === null) {
        await rpc.call("save_skill_version", { filePath, label });
        toast.success(label ? `Saved as ${label}` : "Saved as a version");
      } else {
        await rpc.call("name_skill_version", { filePath, id: naming.id, label });
      }
      setNaming(null);
      await reload();
    });
  };
  const nameForm = (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submitName();
      }}
    >
      <Input
        autoFocus
        aria-label="Version name"
        placeholder="Name, such as 3.1"
        maxLength={40}
        value={naming?.text ?? ""}
        onChange={(event) =>
          setNaming((current) =>
            current === null ? null : { ...current, text: event.target.value },
          )
        }
        className="h-8 max-w-[14rem]"
      />
      <Button type="submit" size="sm" disabled={busy}>
        Save
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => setNaming(null)}
      >
        Cancel
      </Button>
    </form>
  );
  if (opened !== null) {
    return (
      <>
        <p className="text-xs text-muted-foreground">
          What switching to {titleOf(opened)} changes. The files agents run now
          are saved as a version first, so you can switch back.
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
          <Button disabled={busy} onClick={() => use(opened)}>
            Use this version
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
  const { versions, current } = data;
  return (
    <>
      <div className="max-h-[55vh] overflow-y-auto">
        <List>
          {current.saved ? null : (
            <li className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                {naming?.id === null ? (
                  nameForm
                ) : (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="truncate font-medium">
                      {current.title ?? "Current files"}
                    </span>
                    <ActiveBadge />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  What agents run now. Not saved as a version yet.
                </p>
              </div>
              {naming?.id === null ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    setNaming({ id: null, text: current.title ?? "" })
                  }
                >
                  Save as version
                </Button>
              )}
            </li>
          )}
          {versions.map((version) => (
            <li key={version.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                {naming?.id === version.id ? (
                  nameForm
                ) : (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="truncate font-medium">
                      {titleOf(version)}
                    </span>
                    {version.active ? <ActiveBadge /> : null}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {version.title === null ? "" : `${time(version)} · `}
                  {version.reason}
                </p>
              </div>
              {naming?.id === version.id ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  disabled={busy}
                  aria-label={`Rename ${titleOf(version)}`}
                  onClick={() =>
                    setNaming({ id: version.id, text: version.label ?? "" })
                  }
                >
                  Rename
                </Button>
              )}
              {version.active ? null : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Compare with ${titleOf(version)}`}
                    onClick={() => setOpened(version)}
                  >
                    Compare
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy}
                    aria-label={`Use ${titleOf(version)}`}
                    onClick={() => use(version)}
                  >
                    Use
                  </Button>
                </>
              )}
            </li>
          ))}
        </List>
      </div>
      <p className="text-xs text-muted-foreground">
        {versions.length === 0
          ? "No versions yet. My BB saves one before each edit, update and switch."
          : "Agents run the active version. Use puts the chosen version's files in the skill's folder, so the command stays the same; the files there now are saved first. Named versions are kept for good, unnamed ones up to 20."}
      </p>
    </>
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
