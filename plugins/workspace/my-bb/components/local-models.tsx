import { useCallback, useEffect, useState } from "react";
import { UrlLink, useBbNavigate, useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { LocalModel } from "../lib/local-models";
import type { rpcContract } from "../server";
import {
  AskAgent,
  List,
  Status,
  useAction,
  useLoad,
} from "@/components/shared";
import { useOpenSection } from "@/components/sections";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { loadAllSkills } from "@/lib/load-skills";

export const LOCAL_MODELS_CHANGED = "my-bb:local-models-changed";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${value >= 100 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

function versionText(model: LocalModel): string {
  if (!model.registered) return "Not registered";
  if (model.error !== null) return "Version not checked";
  if (model.source === null) {
    return model.installed ? `${model.installed}` : "No update source";
  }
  const installed = model.installed?.replace(/^v/, "") ?? "?";
  if (model.outdated && model.latest) {
    return `${installed} → ${model.latest.replace(/^v/, "")} available`;
  }
  return model.installed ? `${installed}, up to date` : "Update source set";
}

export function LocalModels() {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const openSection = useOpenSection();
  const { busy, run } = useAction();
  const [checking, setChecking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LocalModel | null>(null);
  const [installedSkills, setInstalledSkills] = useState<Set<string>>(
    () => new Set(),
  );

  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("local_models", { refresh: false }), [rpc]),
  );

  useEffect(() => {
    void loadAllSkills(sdk)
      .then((skills) => setInstalledSkills(new Set(skills.map((s) => s.name))))
      .catch(() => setInstalledSkills(new Set()));
  }, [sdk]);

  const checkUpdates = async () => {
    setChecking(true);
    try {
      await rpc.call("local_models", { refresh: true });
      await reload();
      window.dispatchEvent(new Event(LOCAL_MODELS_CHANGED));
    } catch (cause) {
      toast.error("Could not check model updates", {
        description: cause instanceof Error ? cause.message : String(cause),
      });
    } finally {
      setChecking(false);
    }
  };

  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading local models…
      </Status>
    );
  }

  const totalBytes = data.models.reduce((sum, item) => sum + item.sizeBytes, 0);
  const outdated = data.models.filter((item) => item.outdated);

  const startUpdate = (ids: string[]) =>
    void run("update", "Could not start update thread", async () => {
      const { threadId } = await rpc.call("update_local_models", {
        models: ids,
      });
      navigate.toThread(threadId);
    });

  const openFolder = (model: LocalModel) =>
    void run(`open:${model.id}`, `Could not open folder for ${model.name}`, async () => {
      await rpc.call("open_local_model_folder", { id: model.id });
    });

  const deleteModel = (model: LocalModel) =>
    void run(`delete:${model.id}`, `Could not delete ${model.name}`, async () => {
      const res = await rpc.call("delete_local_model", { id: model.id });
      setConfirmDelete(null);
      if (res.removed) {
        toast.success(`Deleted ${model.name}`, {
          description:
            res.freedBytes > 0
              ? `Freed ${formatBytes(res.freedBytes)} from disk.`
              : "Removed from local models registry.",
        });
      }
      await reload();
      window.dispatchEvent(new Event(LOCAL_MODELS_CHANGED));
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            Models installed on this machine.
          </p>
          <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
            {data.rootDir}
            {data.models.length > 0
              ? ` · ${data.models.length} ${data.models.length === 1 ? "model" : "models"} · ${formatBytes(totalBytes)}`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={checking || busy !== null}
            onClick={() => void checkUpdates()}
          >
            {checking ? "Checking…" : "Check updates"}
          </Button>
          {outdated.length > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy !== null}
              onClick={() => startUpdate(outdated.map((m) => m.id))}
            >
              <Icon name="Download" className="size-4" />
              {busy === "update"
                ? "Starting…"
                : `Update ${outdated.length} ${outdated.length === 1 ? "model" : "models"}`}
            </Button>
          ) : null}
          <AskAgent
            label="Add model"
            prompt={`Install a local model into ${data.rootDir} and register it in ${data.rootDir}/models.json (with its name, original download url, folder, task, runtime, linked skills, installedVersion and updates source), then run \`bb my-bb local-models --refresh\`.\n\nModel: `}
          />
        </div>
      </div>

      {data.models.length === 0 ? (
        <Status>
          No local models found in {data.rootDir}. Install a model there and
          register it in models.json.
        </Status>
      ) : (
        <List>
          {data.models.map((model) => (
            <li
              key={model.id}
              className="flex items-start gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {model.url ? (
                    <UrlLink
                      href={model.url}
                      className="break-words text-sm font-medium hover:underline"
                    >
                      {model.name}
                    </UrlLink>
                  ) : (
                    <span className="break-words text-sm font-medium">
                      {model.name}
                    </span>
                  )}
                  {model.task ? (
                    <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      {model.task}
                    </span>
                  ) : null}
                  {model.runtime ? (
                    <span className="text-xs text-muted-foreground">
                      {model.runtime}
                    </span>
                  ) : null}
                  {!model.exists ? (
                    <span className="text-xs text-destructive">
                      Folder missing
                    </span>
                  ) : null}
                </div>

                {model.notes ? (
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    {model.notes}
                  </p>
                ) : null}

                {model.packs.length > 0 || model.skills.length > 0 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                    {model.packs.map((pack) => (
                      <span
                        key={pack}
                        className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                      >
                        pack:{pack}
                      </span>
                    ))}
                    {model.skills.map((skill) => {
                      const active = installedSkills.has(skill);
                      return (
                        <button
                          key={skill}
                          type="button"
                          onClick={() => openSection("skills/mine")}
                          title={
                            active
                              ? `Skill "${skill}" is installed. Open My skills.`
                              : `Skill "${skill}" is referenced in models.json`
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[11px] text-foreground hover:bg-state-hover"
                        >
                          <Icon name="Zap" className="size-3 text-muted-foreground" />
                          <span>{skill}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {model.error ? (
                  <p className="mt-1 break-words text-xs text-destructive">
                    {model.error}
                  </p>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="text-right text-xs text-muted-foreground">
                  <span
                    className={
                      model.outdated
                        ? "block font-medium text-foreground"
                        : "block"
                    }
                  >
                    {versionText(model)}
                  </span>
                  <span className="block tabular-nums">
                    {model.exists ? formatBytes(model.sizeBytes) : "—"}
                  </span>
                </div>

                <div className="flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    disabled={busy !== null || !model.exists}
                    aria-label={`Open ${model.name} folder in Finder`}
                    onClick={() => openFolder(model)}
                  >
                    <Icon name="Folder" className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-destructive"
                    disabled={busy !== null}
                    aria-label={`Delete ${model.name}`}
                    onClick={() => setConfirmDelete(model)}
                  >
                    <Icon name="Trash2" className="size-4" />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </List>
      )}

      <Dialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete local model?</DialogTitle>
            <DialogDescription>
              This permanently deletes the model folder from disk and removes it
              from models.json.
            </DialogDescription>
          </DialogHeader>
          {confirmDelete ? (
            <div className="space-y-3 text-sm">
              <div className="rounded-md border border-border bg-muted/40 p-3">
                <div className="font-medium">{confirmDelete.name}</div>
                <div className="mt-1 break-all font-mono text-xs text-muted-foreground">
                  {confirmDelete.path}
                </div>
                {confirmDelete.exists ? (
                  <div className="mt-1 text-xs text-muted-foreground">
                    Size on disk: {formatBytes(confirmDelete.sizeBytes)}
                  </div>
                ) : null}
              </div>
              {confirmDelete.skills.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Linked {confirmDelete.skills.length === 1 ? "skill" : "skills"}{" "}
                  ({confirmDelete.skills.join(", ")}) will not be deleted
                  automatically.
                </p>
              ) : null}
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => setConfirmDelete(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => deleteModel(confirmDelete)}
                >
                  {busy === `delete:${confirmDelete.id}`
                    ? "Deleting…"
                    : "Delete folder"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
