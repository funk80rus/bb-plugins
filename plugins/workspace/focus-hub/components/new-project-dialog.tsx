import { useEffect, useState, type FormEvent } from "react";
import {
  experimental_showErrorToast,
  useSdk,
} from "@get-bb/plugin-sdk/app";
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
import type { ProjectGroup } from "../server";

export function NewProjectDialog({
  open,
  onOpenChange,
  hosts,
  groups,
  defaultGroupId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hosts: readonly { id: string; name: string }[];
  groups: readonly ProjectGroup[];
  defaultGroupId: string | null;
  onCreated: (projectId: string, groupId: string | null) => Promise<void>;
}) {
  const sdk = useSdk();
  const [name, setName] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [hostId, setHostId] = useState("");
  const [groupId, setGroupId] = useState<string>(defaultGroupId ?? "");
  const [picking, setPicking] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setFolderPath("");
    setGroupId(defaultGroupId ?? "");
    setHostId((prev) => prev || hosts[0]?.id || "");
  }, [open, defaultGroupId, hosts]);

  const effectiveHostId = hostId || hosts[0]?.id || "";

  const pickFolder = async () => {
    if (!effectiveHostId || picking) return;
    setPicking(true);
    try {
      const result = await sdk.hosts.pickFolder({
        hostId: effectiveHostId,
        clientHostId: effectiveHostId,
      });
      if (result.path) {
        setFolderPath(result.path);
        if (!name.trim()) {
          const base = result.path.replace(/\/+$/, "").split("/").pop() ?? "";
          if (base) setName(base);
        }
      }
    } catch (error) {
      experimental_showErrorToast({
        error,
        fallbackMessage: "Could not pick folder",
      });
    } finally {
      setPicking(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedPath = folderPath.trim();
    if (!trimmedName || !trimmedPath || !effectiveHostId || submitting) return;
    setSubmitting(true);
    try {
      const created = await sdk.projects.create({
        name: trimmedName,
        source: {
          type: "local_path",
          hostId: effectiveHostId,
          path: trimmedPath,
        },
      });
      await onCreated(created.id, groupId || null);
      onOpenChange(false);
    } catch (error) {
      experimental_showErrorToast({
        error,
        fallbackMessage: "Could not create project",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            Link a local folder as a project in bb.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">
              Folder path
            </label>
            <div className="flex gap-2">
              <Input
                value={folderPath}
                onChange={(e) => {
                  const val = e.target.value;
                  setFolderPath(val);
                  if (!name.trim()) {
                    const base = val.replace(/\/+$/, "").split("/").pop() ?? "";
                    if (base) setName(base);
                  }
                }}
                placeholder="/Users/you/Projects/my-app"
                className="flex-1 text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!effectiveHostId || picking}
                onClick={pickFolder}
              >
                <Icon name="FolderOpen" className="mr-1.5 size-3.5" />
                {picking ? "Picking…" : "Browse"}
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">
              Project name
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My project"
              className="text-xs"
            />
          </div>

          {groups.length > 0 ? (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                Group
              </label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">Personal</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={
                submitting ||
                !name.trim() ||
                !folderPath.trim() ||
                !effectiveHostId
              }
            >
              {submitting ? "Creating…" : "Create project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function GroupNameDialog({
  open,
  onOpenChange,
  title,
  initialName = "",
  submitLabel = "Save",
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  initialName?: string;
  submitLabel?: string;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) setName(initialName);
  }, [open, initialName]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (error) {
      experimental_showErrorToast({
        error,
        fallbackMessage: "Could not save group",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Group name (e.g. Work, FEIP, HRM)"
            className="text-xs"
          />
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting || !name.trim()}
            >
              {submitting ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
