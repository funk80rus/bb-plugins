import { useCallback, useState } from "react";
import {
  useRealtime,
  useRpc,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import { GithubDialog, InstallFromGithub } from "@/components/github-skills";
import {
  AskAgent,
  Filter,
  PluginIcon,
  SearchInput,
  Status,
  Switch,
  compactNumber,
  useAction,
  useLoad,
} from "@/components/shared";
import { SkillDialog } from "@/components/skill-dialog";
import { SkillTrash } from "@/components/skill-trash";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { loadAllSkills, type Skill } from "@/lib/load-skills";
import { canSwitchSkill, isOwnSkill } from "@/lib/setup";
import type { SkillFacts } from "@/lib/skill-facts";
import type { DisabledSkill } from "@/lib/skill-switch";
import { countListing } from "@/lib/tokens";
import { cn, formatHomePathForDisplay } from "@/lib/utils";

const SOURCES = [
  { value: "mine", label: "Yours" },
  { value: "github", label: "From GitHub" },
  { value: "plugins", label: "From plugins" },
  { value: "favorites", label: "Favorites" },
  { value: "trash", label: "Trash" },
] as const;
const ORDERS = [
  { value: "name", label: "By name" },
  { value: "cost", label: "By cost" },
] as const;

type Order = (typeof ORDERS)[number]["value"];

/** The folder that holds the skill's own folder, such as ~/.agents/skills. */
function skillRoot(skill: { filePath: string }): string {
  return formatHomePathForDisplay(
    skill.filePath.split(/[\\/]/).slice(0, -2).join("/"),
  );
}

/** A skill in use, or one that is switched off and has no id. */
type Row = Skill | DisabledSkill;

/** A plugin's files move when it is updated, so its skills go by name. */
const favoriteKey = (skill: Row) =>
  "id" in skill && skill.pluginId !== null
    ? `${skill.pluginId}:${skill.name}`
    : skill.filePath;

/** Where the skill comes from: its folder, its plugin, or bb. */
const sourceOf = (skill: Row) =>
  !("id" in skill)
    ? skillRoot(skill)
    : (skill.pluginId ?? (isOwnSkill(skill) ? skillRoot(skill) : "bb"));

/** A folder, a plugin, or bb itself. */
const groupIcon = (root: string) =>
  root === "bb" ? "Box" : /[\\/]/.test(root) ? "Folder" : "Puzzle";

/** "3 hours ago" for the last GitHub check. */
function ago(time: number): string {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** A GitHub link to one skill folder, which the install dialog opens directly. */
const skillLink = (repo: string, ref: string, path: string) =>
  path === ""
    ? `https://github.com/${repo}`
    : `https://github.com/${repo}/tree/${ref}/${path}`;

/** View choices that should survive closing the page. */
const VIEW_KEY = "my-bb.skills.view.v2";
type View = { order: Order; expanded: string[] };
function readView(): View {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
    const raw = (saved ?? {}) as Record<string, unknown>;
    return {
      order: raw.order === "cost" ? "cost" : "name",
      expanded: Array.isArray(raw.expanded)
        ? raw.expanded.filter((item): item is string => typeof item === "string")
        : [],
    };
  } catch {
    return { order: "name", expanded: [] };
  }
}

export function MySkills() {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<
    (typeof SOURCES)[number]["value"]
  >("mine");
  const [view, setViewState] = useState<View>(readView);
  const setView = (change: Partial<View>) =>
    setViewState((current) => {
      const next = { ...current, ...change };
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify(next));
      } catch {
        // Storage can be full or blocked; the view still changes.
      }
      return next;
    });
  const [opened, setOpened] = useState<Row | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const { busy, run } = useAction();
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [on, off, facts, favorites, repos] = await Promise.all([
        loadAllSkills(sdk),
        rpc.call("disabled_skills"),
        rpc.call("skill_facts"),
        rpc.call("favorite_skills"),
        rpc.call("github_repos").catch(() => []),
      ]);
      return {
        on,
        off,
        repos,
        favorites: new Set(favorites),
        facts: new Map(facts.map((item) => [item.filePath, item])),
      };
    }, [sdk, rpc]),
  );
  useRealtime("changed", () => void reload());
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading skills…
      </Status>
    );
  }
  const needle = query.trim().toLowerCase();
  const manual = (skill: Row) =>
    "id" in skill && data.facts.get(skill.filePath)?.manualOnly === true;
  const cost = (skill: Row) => (manual(skill) ? 0 : countListing(skill));
  const total = (skills: Row[]) =>
    skills
      .filter((skill) => "id" in skill)
      .reduce((sum, skill) => sum + cost(skill), 0);
  const repoOf = (skill: Row) => data.facts.get(skill.filePath)?.github?.repo ?? null;
  const isShown = (skill: Row) => {
    if (source === "favorites") return data.favorites.has(favoriteKey(skill));
    if (source === "github") return repoOf(skill) !== null;
    const own = !("id" in skill) || isOwnSkill(skill);
    return source === (own ? (repoOf(skill) === null ? "mine" : "github") : "plugins");
  };
  const matches = (skill: Row) =>
    `${skill.name} ${skill.description ?? ""}`.toLowerCase().includes(needle);
  const groups = new Map<string, Row[]>();
  for (const skill of [...data.off, ...data.on]) {
    if (!isShown(skill) || !matches(skill)) continue;
    const root = source === "github" ? repoOf(skill)! : sourceOf(skill);
    groups.set(root, [...(groups.get(root) ?? []), skill]);
  }
  // A repository whose skills are all in the trash still offers its others.
  if (source === "github" && needle === "") {
    for (const repo of data.repos) {
      if (!groups.has(repo.repo)) groups.set(repo.repo, []);
    }
  }
  const repoInfo = (root: string) =>
    source === "github" ? data.repos.find((repo) => repo.repo === root) : undefined;
  const lastCheck = Math.max(0, ...data.repos.map((repo) => repo.checkedAt ?? 0));
  const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);
  const compare = (a: Row, b: Row) =>
    view.order === "cost" ? cost(b) - cost(a) || byName(a, b) : byName(a, b);
  const linked = [...data.facts.values()].some((item) => item.github !== null);
  const act = (key: string, failure: string, work: () => Promise<unknown>) =>
    void run(key, failure, async () => {
      try {
        await work();
      } finally {
        await reload();
      }
    });
  const toggleGroup = (root: string) =>
    setView({
      expanded: view.expanded.includes(root)
        ? view.expanded.filter((item) => item !== root)
        : [...view.expanded, root],
    });
  const setFavorite = (skill: Row, on: boolean) =>
    act(`skill:${skill.filePath}`, "Could not change favorites", () =>
      rpc.call("set_favorite_skill", { key: favoriteKey(skill), on }),
    );
  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <SearchInput label="Search skills" value={query} onChange={setQuery} />
          <InstallFromGithub onInstalled={reload} />
          <AskAgent
            label="New skill"
            prompt={
              "Create a bb skill for me. When it works, log it with `bb my-bb log`.\n\nIt should: "
            }
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Filter
            label="Skill source"
            options={SOURCES}
            value={source}
            onChange={setSource}
          />
          {source === "trash" ? null : (
            <div className="flex flex-wrap gap-1">
              {linked ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() =>
                    act("check", "Could not check for updates", async () => {
                      const { updates, problems } = await rpc.call("check_github");
                      if (problems.length > 0) {
                        toast.error("Some skills could not be checked", {
                          description: problems.join("\n"),
                        });
                      } else {
                        toast.success(
                          updates === 0
                            ? "Everything is up to date"
                            : `Updates found: ${updates}`,
                        );
                      }
                    })
                  }
                >
                  {busy === "check"
                    ? "Checking…"
                    : source === "github" && lastCheck > 0
                      ? `Check for updates · ${ago(lastCheck)}`
                      : "Check for updates"}
                </Button>
              ) : null}
              <Filter
                label="Order"
                options={ORDERS}
                value={view.order}
                onChange={(order) => setView({ order })}
              />
            </div>
          )}
        </div>
      </div>
      {source === "trash" ? (
        <SkillTrash needle={needle} />
      ) : groups.size === 0 ? (
        <Status>
          {needle
            ? "No matching skills."
            : source === "favorites"
              ? "Star a skill to see it here."
              : source === "github"
                ? "Skills you install from GitHub show up here, one folder per repository."
                : "No skills here yet."}
        </Status>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {[...groups]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([root, skills]) => {
              const switchable = skills.filter(
                (skill) => !("id" in skill) || canSwitchSkill(skill),
              );
              const anyOn = switchable.some((skill) => "id" in skill);
              // A search or a single group shows its skills right away.
              const forced = needle !== "" || groups.size === 1;
              const open =
                forced || view.expanded.includes(root);
              const onCount = skills.filter((skill) => "id" in skill).length;
              return (
                <section
                  key={root}
                  className="min-w-0 rounded-lg border border-border bg-card"
                >
                  <div className="flex items-center gap-2 p-2 pr-3">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => (forced ? undefined : toggleGroup(root))}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                    >
                      <PluginIcon icon={source === "github" ? "Github" : groupIcon(root)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {root}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {source === "plugins"
                            ? `${skills.length} skills`
                            : `${onCount} of ${skills.length} on`}
                          {` · ~${compactNumber.format(total(skills))} tokens`}
                          {(() => {
                            if (source !== "github") return null;
                            const updates = skills.filter(
                              (skill) => data.facts.get(skill.filePath)?.github?.updateAvailable,
                            ).length;
                            const extra = repoInfo(root)?.available.length ?? 0;
                            return (
                              <>
                                {updates > 0 ? (
                                  <span className="text-foreground">{` · ${updates} with updates`}</span>
                                ) : null}
                                {extra > 0 ? ` · ${extra} more in the repository` : null}
                              </>
                            );
                          })()}
                        </span>
                      </span>
                      <Icon
                        name="ChevronRight"
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground transition-transform",
                          open && "rotate-90",
                        )}
                      />
                    </button>
                    {(source === "mine" || source === "github") &&
                    needle === "" &&
                    switchable.length > 0 ? (
                      <Switch
                        checked={anyOn}
                        disabled={busy !== null}
                        label={`All skills in ${root}`}
                        onChange={(on) =>
                          act(root, `Could not turn ${root} ${on ? "on" : "off"}`, () =>
                            rpc.call("set_skill_group", {
                              filePaths: switchable.map((skill) => skill.filePath),
                              on,
                            }),
                          )
                        }
                      />
                    ) : null}
                  </div>
                  {open ? (
                    <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5 border-t border-border p-2 sm:grid-cols-2 md:grid-cols-3">
                      {[...skills].sort(compare).map((skill) => (
                        <SkillTile
                          key={skill.filePath}
                          skill={skill}
                          tokens={manual(skill) ? null : countListing(skill)}
                          starred={data.favorites.has(favoriteKey(skill))}
                          facts={data.facts.get(skill.filePath)}
                          busy={busy !== null}
                          onOpen={() => setOpened(skill)}
                          onUpdate={() => setUpdating(skill.filePath)}
                          onSwitch={(next) =>
                            act(
                              `skill:${skill.filePath}`,
                              `Could not turn ${skill.name} ${next ? "on" : "off"}`,
                              () =>
                                rpc.call("set_skill", {
                                  filePath: skill.filePath,
                                  on: next,
                                }),
                            )
                          }
                        />
                      ))}
                    </ul>
                  ) : null}
                  {open && (repoInfo(root)?.available.length ?? 0) > 0 ? (
                    <div className="border-t border-border p-2">
                      <div className="px-1 pb-1.5 text-[11px] text-muted-foreground">
                        Not installed
                      </div>
                      <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5 sm:grid-cols-2 md:grid-cols-3">
                        {repoInfo(root)!.available
                          .filter((item) => needle === "" || item.name.toLowerCase().includes(needle))
                          .map((item) => {
                            const info = repoInfo(root)!;
                            return (
                              <li
                                key={item.path}
                                className="flex min-h-9 items-center gap-2 rounded-md border border-dashed border-border px-2.5 py-1"
                                title={item.description || item.path}
                              >
                                <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                                  {item.name}
                                </span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-6 px-2 text-[11px]"
                                  aria-label={`Install ${item.name}`}
                                  onClick={() =>
                                    setAdding(skillLink(info.repo, info.ref, item.path))
                                  }
                                >
                                  Add
                                </Button>
                              </li>
                            );
                          })}
                      </ul>
                    </div>
                  ) : null}
                </section>
              );
            })}
        </div>
      )}
      {opened === null ? null : (
        <OpenedSkill
          key={opened.filePath}
          // The list's fresh row, so a version switch shows its description.
          skill={
            [...data.off, ...data.on].find(
              (skill) => skill.filePath === opened.filePath,
            ) ?? opened
          }
          facts={data.facts.get(opened.filePath)}
          manual={manual(opened)}
          starred={data.favorites.has(favoriteKey(opened))}
          busy={busy !== null}
          onClose={() => setOpened(null)}
          onSaved={reload}
          onStar={(on) => setFavorite(opened, on)}
          onAuto={(auto) =>
            act(`skill:${opened.filePath}`, "Could not change automatic use", async () => {
              await rpc.call("set_skill_auto", { filePath: opened.filePath, auto });
              toast.success(
                auto
                  ? `Agents can use ${opened.name} on their own`
                  : `${opened.name} runs only when you call it`,
              );
            })
          }
          onTrash={() =>
            act(`skill:${opened.filePath}`, "Could not delete the skill", async () => {
              await rpc.call("trash_skill", { filePath: opened.filePath });
              toast.success(`${opened.name} moved to trash`);
              setOpened(null);
            })
          }
        />
      )}
      {adding === null ? null : (
        <GithubDialog
          filePath={null}
          link={adding}
          onClose={() => setAdding(null)}
          onInstalled={reload}
        />
      )}
      {updating === null ? null : (
        <GithubDialog
          filePath={updating}
          onClose={() => setUpdating(null)}
          onInstalled={reload}
        />
      )}
    </div>
  );
}

/** The skill's dialog, with the facts and actions that are not on the tile. */
function OpenedSkill({
  skill,
  facts,
  manual,
  starred,
  busy,
  onClose,
  onSaved,
  onStar,
  onAuto,
  onTrash,
}: {
  skill: Row;
  facts: SkillFacts | undefined;
  manual: boolean;
  starred: boolean;
  busy: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onStar: (on: boolean) => void;
  onAuto: (auto: boolean) => void;
  onTrash: () => void;
}) {
  const on = "id" in skill;
  const editable = !on || canSwitchSkill(skill);
  const auto = !(facts?.manualOnly ?? manual);
  return (
    <SkillDialog
      skill={skill}
      onClose={onClose}
      onSaved={onSaved}
      control={
        editable ? (
          <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
            <div className="min-w-0">
              <div className="text-sm">Agents use it on their own</div>
              <div className="text-xs text-muted-foreground">
                {auto
                  ? "Its description is in every thread; agents call it when it fits."
                  : `Off: runs only when you call /${skill.name}, and takes no context until then.`}
              </div>
            </div>
            <Switch
              checked={auto}
              disabled={busy}
              label="Agents use it on their own"
              onChange={onAuto}
            />
          </div>
        ) : null
      }
      facts={
        <>
          {!on
            ? "Off"
            : manual
              ? "Manual: takes no context until you call it"
              : `~${countListing(skill)} tokens in every thread`}
          {facts?.github ? ` · ${facts.github.repo}` : ""}
        </>
      }
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-pressed={starred}
            onClick={() => onStar(!starred)}
          >
            <Star filled={starred} />
            {starred ? "In favorites" : "Add to favorites"}
          </Button>
          {!on || canSwitchSkill(skill) ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              disabled={busy}
              onClick={onTrash}
            >
              <Icon name="Trash2" className="size-4" />
              Move to trash
            </Button>
          ) : null}
        </>
      }
    />
  );
}

/** A skill's name and switch; everything else is in its dialog. */
function SkillTile({
  skill,
  tokens,
  starred,
  facts,
  busy,
  onOpen,
  onUpdate,
  onSwitch,
}: {
  skill: Row;
  tokens: number | null;
  starred: boolean;
  facts: SkillFacts | undefined;
  busy: boolean;
  onOpen: () => void;
  onUpdate: () => void;
  onSwitch: (on: boolean) => void;
}) {
  const on = "id" in skill;
  return (
    <li className="flex min-h-9 items-center gap-2 rounded-md border border-border px-2.5 py-1 hover:bg-muted/40">
      <button
        type="button"
        onClick={onOpen}
        title={
          tokens === null
            ? "Manual: takes no context until you call it"
            : `~${tokens} tokens in every thread${on ? "" : " when it is on"}`
        }
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-sm",
          on ? "" : "text-muted-foreground",
        )}
      >
        <span className="truncate">{skill.name}</span>
        {starred ? (
          <span className="shrink-0 text-muted-foreground" aria-label="Favorite">
            <Star filled small />
          </span>
        ) : null}
      </button>
      {facts?.github?.updateAvailable ? (
        <Button
          variant="outline"
          size="sm"
          className="h-6 px-2 text-[11px]"
          aria-label={`Review the update of ${skill.name}`}
          onClick={onUpdate}
        >
          Update
        </Button>
      ) : null}
      {!on || canSwitchSkill(skill) ? (
        <Switch
          checked={on}
          disabled={busy}
          label={skill.name}
          onChange={onSwitch}
        />
      ) : null}
    </li>
  );
}

/** bb's icon set has no star. */
function Star({ filled, small = false }: { filled: boolean; small?: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={small ? "size-3" : "size-4"}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
    >
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" />
    </svg>
  );
}
