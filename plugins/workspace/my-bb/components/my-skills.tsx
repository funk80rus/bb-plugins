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
  List,
  SearchInput,
  Section,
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
import { formatHomePathForDisplay } from "@/lib/utils";

const SOURCES = [
  { value: "mine", label: "Yours" },
  { value: "plugins", label: "From plugins" },
  { value: "favorites", label: "Favorites" },
  { value: "trash", label: "Trash" },
] as const;
const ORDERS = [
  { value: "name", label: "By name" },
  { value: "cost", label: "By cost" },
] as const;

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

export function MySkills() {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<
    (typeof SOURCES)[number]["value"]
  >("mine");
  const [order, setOrder] = useState<"name" | "cost">("name");
  const [opened, setOpened] = useState<Row | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const { busy, run } = useAction();
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [on, off, facts, favorites] = await Promise.all([
        loadAllSkills(sdk),
        rpc.call("disabled_skills"),
        rpc.call("skill_facts"),
        rpc.call("favorite_skills"),
      ]);
      return {
        on,
        off,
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
  const cost = (skill: Row) =>
    "id" in skill && !data.facts.get(skill.filePath)?.manualOnly
      ? countListing(skill)
      : 0;
  const total = (skills: Row[]) =>
    skills.reduce((sum, skill) => sum + cost(skill), 0);
  const groups = new Map<string, Row[]>();
  const add = (root: string, skill: Row) => {
    if (
      `${skill.name} ${skill.description ?? ""}`.toLowerCase().includes(needle)
    ) {
      groups.set(root, [...(groups.get(root) ?? []), skill]);
    }
  };
  const isShown = (skill: Row) => {
    if (source === "favorites") return data.favorites.has(favoriteKey(skill));
    const own = !("id" in skill) || isOwnSkill(skill);
    return source === (own ? "mine" : "plugins");
  };
  for (const skill of data.off.filter(isShown)) add(skillRoot(skill), skill);
  for (const skill of data.on.filter(isShown)) {
    add(
      skill.pluginId ?? (isOwnSkill(skill) ? skillRoot(skill) : "bb"),
      skill,
    );
  }
  const linked = [...data.facts.values()].some((item) => item.github !== null);
  const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);
  const act = (key: string, failure: string, work: () => Promise<unknown>) =>
    void run(key, failure, async () => {
      try {
        await work();
      } finally {
        await reload();
      }
    });
  return (
    <div className="space-y-6">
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
                  {busy === "check" ? "Checking…" : "Check for updates"}
                </Button>
              ) : null}
              <Filter
                label="Order"
                options={ORDERS}
                value={order}
                onChange={setOrder}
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
              : "No skills here yet."}
        </Status>
      ) : null}
      {[...groups]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([root, skills]) => {
        const switchable = skills.filter(
          (skill) => !("id" in skill) || canSwitchSkill(skill),
        );
        const anyOn = switchable.some((skill) => "id" in skill);
        return (
          <Section
            key={root}
            action={
              // A search shows a part of the group, and the switch is for all.
              source === "mine" && needle === "" && switchable.length > 0 ? (
                <div className="pr-4">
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
                </div>
              ) : null
            }
            title={`${root} (${
              source === "mine" || source === "favorites"
                ? `${skills.filter((skill) => "id" in skill).length} of ${skills.length} on`
                : skills.length
            } · ~${compactNumber.format(total(skills))} tokens)`}
          >
            <List>
              {skills
                .sort((a, b) =>
                  order === "cost" ? cost(b) - cost(a) || byName(a, b) : byName(a, b),
                )
                .map((skill) => {
                  const key = `skill:${skill.filePath}`;
                  const on = "id" in skill;
                  const starred = data.favorites.has(favoriteKey(skill));
                  const facts = data.facts.get(skill.filePath);
                  return (
                    <li
                      key={skill.filePath}
                      className="flex items-start gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <button
                            type="button"
                            onClick={() => setOpened(skill)}
                            className={`max-w-full cursor-pointer break-words text-left text-sm font-medium hover:underline ${on ? "" : "text-muted-foreground"}`}
                          >
                            {skill.name}
                          </button>
                          <Facts skill={skill} facts={facts} />
                        </div>
                        {skill.description ? (
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                            {skill.description}
                          </p>
                        ) : null}
                      </div>
                      {facts?.github?.updateAvailable ? (
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Review the update of ${skill.name}`}
                          onClick={() => setUpdating(skill.filePath)}
                        >
                          Update
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon"
                        className={`size-7 ${starred ? "text-foreground" : "text-muted-foreground"}`}
                        disabled={busy !== null}
                        aria-pressed={starred}
                        aria-label={`Favorite ${skill.name}`}
                        onClick={() =>
                          act(key, "Could not change favorites", () =>
                            rpc.call("set_favorite_skill", {
                              key: favoriteKey(skill),
                              on: !starred,
                            }),
                          )
                        }
                      >
                        <Star filled={starred} />
                      </Button>
                      {!on || canSwitchSkill(skill) ? (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 text-muted-foreground"
                            disabled={busy !== null}
                            aria-label={`Move ${skill.name} to trash`}
                            onClick={() =>
                              act(key, "Could not delete the skill", async () => {
                                await rpc.call("trash_skill", {
                                  filePath: skill.filePath,
                                });
                                toast.success(`${skill.name} moved to trash`);
                              })
                            }
                          >
                            <Icon name="Trash2" className="size-4" />
                          </Button>
                          <Switch
                            checked={on}
                            disabled={busy !== null}
                            label={skill.name}
                            onChange={(next) =>
                              act(
                                key,
                                `Could not turn ${skill.name} ${next ? "on" : "off"}`,
                                () =>
                                  rpc.call("set_skill", {
                                    filePath: skill.filePath,
                                    on: next,
                                  }),
                              )
                            }
                          />
                        </>
                      ) : null}
                    </li>
                  );
                })}
            </List>
          </Section>
        );
      })}
      {opened === null ? null : (
        <SkillDialog
          key={opened.filePath}
          skill={opened}
          onClose={() => setOpened(null)}
          onSaved={reload}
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

/** bb's icon set has no star. */
function Star({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-4"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
    >
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" />
    </svg>
  );
}

/** Small facts next to the name: what it adds to a thread, and its origin. */
function Facts({
  skill,
  facts,
}: {
  skill: Row;
  facts: SkillFacts | undefined;
}) {
  const on = "id" in skill;
  return (
    <span className="text-[11px] text-muted-foreground">
      {on && facts?.manualOnly ? (
        <span title="Takes no context until you call it">manual</span>
      ) : (
        <span
          title={
            on
              ? "About this many tokens in every thread"
              : "About this many tokens in every thread when it is on"
          }
        >
          ~{countListing(skill)} tokens
        </span>
      )}
      {facts?.github ? ` · ${facts.github.repo}` : ""}
    </span>
  );
}
