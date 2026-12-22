import { useCallback, useEffect, useRef, useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import { List, Status, useAction, useLoad } from "@/components/shared";
import { SkillCheck, useSkillCheck } from "@/components/skill-check";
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
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import type { FoundSkill } from "@/lib/skill-github";
import { countListing } from "@/lib/tokens";

interface Checkout {
  id: string;
  repo: string;
  ref: string;
  skills: FoundSkill[];
}

/** Opens the dialog that installs skills by link. */
export function InstallFromGithub({
  onInstalled,
}: {
  onInstalled?: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Icon name="Github" className="size-4" />
        Install from GitHub
      </Button>
      {open ? (
        <GithubDialog
          filePath={null}
          onClose={() => setOpen(false)}
          onInstalled={onInstalled}
        />
      ) : null}
    </>
  );
}

/** Asks for a link, or starts with the update of one linked skill. */
export function GithubDialog({
  filePath,
  link: startLink,
  onClose,
  onInstalled,
}: {
  filePath: string | null;
  /** Opens this link right away, e.g. one skill from a known repository. */
  link?: string;
  onClose: () => void;
  onInstalled?: () => Promise<void>;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { busy, run } = useAction();
  const [link, setLink] = useState("");
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [chosen, setChosen] = useState<FoundSkill | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The download is deleted when the dialog closes, even while it is running.
  const closed = useRef(false);
  const download = useCallback(
    async (input: { link: string } | { filePath: string }) => {
      setError(null);
      try {
        const next = await rpc.call("open_github", input);
        if (closed.current) {
          await rpc.call("close_github", { id: next.id });
          return;
        }
        setCheckout(next);
        const [only] = next.skills;
        if (next.skills.length === 1 && only?.problem === null) setChosen(only);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [rpc],
  );
  useEffect(() => {
    closed.current = false;
    if (filePath !== null) void download({ filePath });
    else if (startLink) void download({ link: startLink });
    return () => {
      closed.current = true;
    };
  }, [download, filePath, startLink]);
  const id = checkout?.id;
  useEffect(() => {
    if (id === undefined) return;
    return () => void rpc.call("close_github", { id }).catch(() => undefined);
  }, [rpc, id]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && busy !== "install") onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {chosen === null
              ? "Install from GitHub"
              : `${chosen.filePath === null ? "Install" : "Update"} ${chosen.name}`}
          </DialogTitle>
          <DialogDescription>
            {checkout === null
              ? "Link to a public repository, or to one skill's folder in it."
              : chosen === null
                ? `${checkout.repo} · ${checkout.skills.length} skills`
                : `From ${checkout.repo}. Agents follow what a skill says and can run its files, so check it first.`}
          </DialogDescription>
        </DialogHeader>
        {checkout === null ? (
          filePath !== null ? (
            <Status
              error={error}
              onRetry={() => void download({ filePath })}
            >
              Downloading from GitHub…
            </Status>
          ) : (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void run("download", "Could not open the link", () =>
                  download({ link }),
                );
              }}
            >
              <div className="flex gap-2">
                <Input
                  autoFocus
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  aria-label="GitHub link"
                  placeholder="https://github.com/owner/repo"
                  className="h-8 min-w-0 flex-1"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={link.trim() === "" || busy !== null}
                >
                  {busy === null ? "Open" : "Downloading…"}
                </Button>
              </div>
              {error === null ? null : (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              )}
            </form>
          )
        ) : chosen === null ? (
          <FoundSkills skills={checkout.skills} onChoose={setChosen} />
        ) : (
          <Review
            key={chosen.path}
            id={checkout.id}
            skill={chosen}
            busy={busy !== null}
            onBack={
              checkout.skills.length > 1 ? () => setChosen(null) : undefined
            }
            onInstall={(done) =>
              void run("install", "Could not install the skill", async () => {
                await rpc.call("install_github", {
                  id: checkout.id,
                  path: chosen.path,
                });
                toast.success(`${chosen.name} ${done}`);
                onClose();
                await onInstalled?.();
              })
            }
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function FoundSkills({
  skills,
  onChoose,
}: {
  skills: FoundSkill[];
  onChoose: (skill: FoundSkill) => void;
}) {
  return (
    <div className="max-h-[60vh] overflow-y-auto">
      <List>
        {skills.map((skill) => (
          <li key={skill.path} className="flex items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="break-words text-sm">{skill.name}</div>
              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                {skill.description}
              </p>
              <p className="mt-1 break-all text-xs text-muted-foreground">
                {skill.problem ??
                  `${skill.path || "Whole repository"} · ~${countListing(skill)} tokens`}
              </p>
            </div>
            {skill.problem === null ? (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Review ${skill.name}`}
                onClick={() => onChoose(skill)}
              >
                {skill.filePath === null ? "Install" : "Compare"}
              </Button>
            ) : null}
          </li>
        ))}
      </List>
    </div>
  );
}

function Review({
  id,
  skill,
  busy,
  onBack,
  onInstall,
}: {
  id: string;
  skill: FoundSkill;
  busy: boolean;
  onBack?: () => void;
  onInstall: (done: string) => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { data, error, reload } = useLoad(
    useCallback(
      () => rpc.call("review_github", { id, path: skill.path }),
      [rpc, id, skill.path],
    ),
  );
  const check = useSkillCheck({ kind: "github", id, path: skill.path });
  const isNew = skill.filePath === null;
  const same = data?.changes.length === 0;
  return (
    <>
      <SkillCheck check={check} />
      {data === null ? (
        <Status error={error} onRetry={() => void reload()}>
          Comparing…
        </Status>
      ) : same ? (
        <Status>
          Your copy is the same. Link it to get updates from this repository.
        </Status>
      ) : (
        <SkillChanges changes={data.changes} />
      )}
      {data === null || isNew || same ? null : (
        <p className="text-xs text-muted-foreground">
          {data.replacesEdits
            ? "Your copy has changes that are not from GitHub; the update replaces them. "
            : ""}
          The current copy is saved in the skill's versions first.
        </p>
      )}
      <DialogFooter>
        {onBack === undefined ? null : (
          <Button variant="outline" disabled={busy} onClick={onBack}>
            Back
          </Button>
        )}
        <Button
          variant={check.warned ? "outline" : "default"}
          disabled={data === null || busy || check.running}
          onClick={() =>
            onInstall(isNew ? "installed" : same ? "linked" : "updated")
          }
        >
          {isNew ? "Install" : same ? "Link" : "Update"}
          {check.warned ? " anyway" : ""}
        </Button>
      </DialogFooter>
    </>
  );
}
