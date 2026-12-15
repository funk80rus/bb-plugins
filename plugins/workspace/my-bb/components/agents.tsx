import { useCallback, useState } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import type { Role, RolesOverview, Team } from "@/lib/roles";
import {
  List,
  Section,
  Status,
  useAction,
  useLoad,
} from "@/components/shared";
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
import { cn } from "@/lib/utils";

const DOT: Record<string, string> = {
  red: "bg-red-500",
  orange: "bg-orange-500",
  amber: "bg-amber-500",
  green: "bg-emerald-500",
  teal: "bg-teal-500",
  blue: "bg-blue-500",
  violet: "bg-violet-500",
  pink: "bg-pink-500",
};

const textareaClass =
  "w-full resize-none rounded-md border border-input bg-transparent p-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

interface Doomed {
  kind: "role" | "team";
  id: string;
  name: string;
}

interface Target {
  kind: "role" | "team";
  slug: string;
  name: string;
}

export function Agents() {
  const rpc = useRpc<typeof rpcContract>();
  const { busy, run } = useAction();
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const [deleting, setDeleting] = useState<Doomed | null>(null);
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [starting, setStarting] = useState<Target | null>(null);
  const { data, error, reload } = useLoad(
    useCallback(() => rpc.call("roles"), [rpc]),
  );
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading agents…
      </Status>
    );
  }
  if (!data.available) {
    return (
      <Status>
        Agents come from the Agent Roles plugin. Install it or switch it on to
        see them here.
      </Status>
    );
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Roles from Agent Roles. Type @ and a role's name in a message.
        </p>
        <Button variant="outline" size="sm" onClick={() => setEditing("new")}>
          <Icon name="Plus" className="size-4" />
          New agent
        </Button>
      </div>
      {data.roles.length === 0 ? (
        <Status>No agents yet.</Status>
      ) : (
        <List>
          {data.roles.map((role) => (
            <li key={role.id} className="flex items-center gap-3 px-4 py-3">
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  DOT[role.color] ?? "bg-muted-foreground",
                )}
              />
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setEditing(role)}
                  className="max-w-full cursor-pointer break-words text-left text-sm hover:underline"
                >
                  {role.name}
                </button>
                {role.model ? (
                  <span className="ml-2 text-xs text-muted-foreground/70">
                    {role.model}
                  </span>
                ) : null}
                {role.description ? (
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                    {role.description}
                  </p>
                ) : null}
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Start ${role.name}`}
                onClick={() =>
                  setStarting({
                    kind: "role",
                    slug: role.slug,
                    name: role.name,
                  })
                }
              >
                Start
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground"
                aria-label={`Delete ${role.name}`}
                onClick={() =>
                  setDeleting({ kind: "role", id: role.id, name: role.name })
                }
              >
                <Icon name="Trash2" className="size-4" />
              </Button>
            </li>
          ))}
        </List>
      )}
      <Section
        title="Teams"
        action={
          <Button
            variant="outline"
            size="sm"
            disabled={data.roles.length === 0}
            onClick={() => setCreatingTeam(true)}
          >
            <Icon name="Plus" className="size-4" />
            New team
          </Button>
        }
      >
        {data.teams.length === 0 ? (
          <Status>No teams yet.</Status>
        ) : (
          <List>
            {data.teams.map((team) => (
              <li key={team.slug} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm">{team.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {steps(team, data.roles)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Run ${team.name}`}
                  onClick={() =>
                    setStarting({
                      kind: "team",
                      slug: team.slug,
                      name: team.name,
                    })
                  }
                >
                  Run
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  aria-label={`Delete ${team.name}`}
                  onClick={() =>
                    setDeleting({ kind: "team", id: team.id, name: team.name })
                  }
                >
                  <Icon name="Trash2" className="size-4" />
                </Button>
              </li>
            ))}
          </List>
        )}
      </Section>
      {creatingTeam ? (
        <TeamDialog
          roles={data.roles}
          onClose={() => setCreatingTeam(false)}
          onSaved={reload}
        />
      ) : null}
      {editing === null ? null : (
        <AgentDialog
          key={editing === "new" ? "new" : editing.id}
          role={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
      {starting === null ? null : (
        <StartDialog
          target={starting}
          projects={data.projects}
          onClose={() => setStarting(null)}
        />
      )}
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && busy === null) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleting?.name}?</DialogTitle>
            <DialogDescription>
              {deleting?.kind === "team"
                ? "This deletes the team from Agent Roles. Its roles stay. You can't undo it."
                : "This deletes the role from Agent Roles. Teams that use it will stop working. You can't undo it."}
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
                void run("delete", "Could not delete", async () => {
                  const { kind, id } = deleting;
                  await rpc.call(
                    kind === "role" ? "delete_role" : "delete_team",
                    { id },
                  );
                  setDeleting(null);
                  await reload();
                });
              }}
            >
              {deleting?.kind === "team" ? "Delete team" : "Delete agent"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** "Analyst → Developer + QA → Reviewer": each column can start together. */
function steps(team: Team, roles: Role[]): string {
  const depth = new Map<string, number>();
  const depthOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    const inputs = team.nodes.find((node) => node.id === id)?.inputs ?? [];
    // Agent Roles refuses cycles, so this ends.
    const value = Math.max(0, ...inputs.map((input) => depthOf(input) + 1));
    depth.set(id, value);
    return value;
  };
  const columns: string[][] = [];
  for (const node of team.nodes) {
    const name =
      roles.find((role) => role.slug === node.roleSlug)?.name ?? node.roleSlug;
    (columns[depthOf(node.id)] ??= []).push(name);
  }
  return columns.map((column) => column.join(" + ")).join(" → ");
}

function StartDialog({
  target,
  projects,
  onClose,
}: {
  target: Target;
  projects: RolesOverview["projects"];
  onClose: () => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const { busy, run } = useAction();
  const [prompt, setPrompt] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open || busy !== null) return;
        if (prompt.trim() !== "" && !window.confirm("Discard the task?")) return;
        onClose();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {target.kind === "role" ? "Start" : "Run"} {target.name}
          </DialogTitle>
          <DialogDescription>
            {target.kind === "role"
              ? "Opens a new thread with this role, its model and permissions."
              : "Starts a thread for each step of the team."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run("start", "Could not start", async () => {
              const input = { slug: target.slug, prompt, projectId };
              if (target.kind === "role") {
                const { threadId } = await rpc.call("start_role", input);
                onClose();
                navigate.toThread(threadId);
              } else {
                await rpc.call("run_team", input);
                onClose();
                toast.success(`${target.name} is running`, {
                  description: "Follow it on the Agent Roles page.",
                });
              }
            });
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>Task</span>
            <textarea
              autoFocus
              value={prompt}
              maxLength={50_000}
              onChange={(event) => setPrompt(event.target.value)}
              className={cn(textareaClass, "h-32")}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Project</span>
            <select
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className="block h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <DialogFooter>
            <Button
              type="submit"
              disabled={
                busy !== null || prompt.trim() === "" || projectId === ""
              }
            >
              {target.kind === "role" ? "Start" : "Run"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AgentDialog({
  role,
  onClose,
  onSaved,
}: {
  role: Role | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { busy, run } = useAction();
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [instructions, setInstructions] = useState(role?.instructions ?? "");
  const dirty =
    name !== (role?.name ?? "") ||
    description !== (role?.description ?? "") ||
    instructions !== (role?.instructions ?? "");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open || busy !== null) return;
        if (dirty && !window.confirm("Discard your changes?")) return;
        onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{role?.name ?? "New agent"}</DialogTitle>
          <DialogDescription>
            Saved in Agent Roles.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run("save", "Could not save the agent", async () => {
              await rpc.call("save_role", {
                id: role?.id ?? null,
                name,
                description,
                instructions,
              });
              onClose();
              await onSaved();
            });
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>Name</span>
            <Input
              autoFocus
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>When to use it</span>
            <Input
              value={description}
              maxLength={300}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Instructions</span>
            <textarea
              value={instructions}
              maxLength={20_000}
              onChange={(event) => setInstructions(event.target.value)}
              placeholder="Who the agent is, how it works, what it must not do"
              className={cn(textareaClass, "h-[40vh]")}
            />
          </label>
          <DialogFooter>
            <Button
              type="submit"
              disabled={
                !dirty ||
                busy !== null ||
                name.trim() === "" ||
                instructions.trim() === ""
              }
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TeamDialog({
  roles,
  onClose,
  onSaved,
}: {
  roles: Role[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { busy, run } = useAction();
  const [name, setName] = useState("");
  const [steps, setSteps] = useState([{ key: 0, roles: [] as string[], task: "" }]);
  const dirty =
    name !== "" ||
    steps.length > 1 ||
    steps.some((step) => step.roles.length > 0 || step.task !== "");
  const change = (key: number, patch: Partial<(typeof steps)[number]>) =>
    setSteps((all) =>
      all.map((step) => (step.key === key ? { ...step, ...patch } : step)),
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open || busy !== null) return;
        if (dirty && !window.confirm("Discard your changes?")) return;
        onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New team</DialogTitle>
          <DialogDescription>
            Steps run in order. Roles in the same step work at the same time, and
            each step gets the results of the one before.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run("save", "Could not create the team", async () => {
              await rpc.call("create_team", {
                name,
                steps: steps.map(({ roles, task }) => ({ roles, task })),
              });
              onClose();
              await onSaved();
            });
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>Name</span>
            <Input
              autoFocus
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {steps.map((step, index) => (
            <fieldset
              key={step.key}
              className="space-y-2 rounded-lg border border-border p-3"
            >
              <div className="flex min-h-7 items-center justify-between">
                <span className="text-sm">Step {index + 1}</span>
                {steps.length === 1 ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground"
                    aria-label={`Remove step ${index + 1}`}
                    onClick={() =>
                      setSteps((all) => all.filter((s) => s.key !== step.key))
                    }
                  >
                    <Icon name="Trash2" className="size-4" />
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {roles.map((role) => {
                  const on = step.roles.includes(role.slug);
                  return (
                    <button
                      key={role.slug}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        change(step.key, {
                          roles: on
                            ? step.roles.filter((slug) => slug !== role.slug)
                            : [...step.roles, role.slug],
                        })
                      }
                      className={cn(
                        "cursor-pointer rounded-full border px-3 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        on
                          ? "border-foreground bg-foreground text-background"
                          : "border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {role.name}
                    </button>
                  );
                })}
              </div>
              <textarea
                aria-label={`What step ${index + 1} should do`}
                value={step.task}
                maxLength={10_000}
                onChange={(event) =>
                  change(step.key, { task: event.target.value })
                }
                placeholder="What this step should do (optional)"
                className={cn(textareaClass, "h-16")}
              />
            </fieldset>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={steps.length >= 12}
            onClick={() =>
              setSteps((all) => [
                ...all,
                { key: all[all.length - 1]!.key + 1, roles: [], task: "" },
              ])
            }
          >
            <Icon name="Plus" className="size-4" />
            Add step
          </Button>
          <DialogFooter>
            <Button
              type="submit"
              disabled={
                busy !== null ||
                name.trim() === "" ||
                steps.some((step) => step.roles.length === 0)
              }
            >
              Create team
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
