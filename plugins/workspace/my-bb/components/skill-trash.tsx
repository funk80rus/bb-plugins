import { useCallback, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import { List, Status, useAction, useLoad } from "@/components/shared";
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
import type { TrashedSkill } from "@/lib/skill-store";
import { formatHomePathForDisplay } from "@/lib/utils";

/** Deleted skills; they stay until the user deletes them for good. */
export function SkillTrash({ needle }: { needle: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const [deleting, setDeleting] = useState<TrashedSkill | null>(null);
  const { busy, run } = useAction();
  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("trashed_skills"), [rpc]),
  );
  useRealtime("changed", () => void reload());
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading trash…
      </Status>
    );
  }
  const shown = data.filter((skill) =>
    `${skill.name} ${skill.description ?? ""}`.toLowerCase().includes(needle),
  );
  return (
    <>
      {shown.length === 0 ? (
        <Status>
          {needle ? "No matching skills." : "The trash is empty."}
        </Status>
      ) : (
        <List>
          {shown.map((skill) => (
            <li key={skill.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="break-words text-sm">{skill.name}</div>
                <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                  {skill.description}
                </p>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  Deleted{" "}
                  {new Date(skill.deletedAt).toLocaleDateString("en", {
                    dateStyle: "medium",
                  })}{" "}
                  from{" "}
                  {formatHomePathForDisplay(
                    skill.filePath.split(/[\\/]/).slice(0, -2).join("/"),
                  )}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null}
                aria-label={`Restore ${skill.name}`}
                onClick={() =>
                  void run(skill.id, "Could not restore the skill", async () => {
                    await rpc.call("restore_trashed_skill", { id: skill.id });
                    toast.success(`${skill.name} restored`);
                    await reload();
                  })
                }
              >
                Restore
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground"
                disabled={busy !== null}
                aria-label={`Delete ${skill.name} forever`}
                onClick={() => setDeleting(skill)}
              >
                <Icon name="Trash2" className="size-4" />
              </Button>
            </li>
          ))}
        </List>
      )}
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && busy === null) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleting?.name} forever?</DialogTitle>
            <DialogDescription>
              This deletes its files and saved versions. You can't undo it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={() => {
                if (deleting === null) return;
                void run("delete", "Could not delete the skill", async () => {
                  await rpc.call("delete_trashed_skill", { id: deleting.id });
                  setDeleting(null);
                  await reload();
                });
              }}
            >
              Delete forever
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
