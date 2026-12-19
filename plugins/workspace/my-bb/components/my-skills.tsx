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
  { value: "plugins", label: "From plugins" },
  { value: "favorites", label: "Favorites" },
  { value: "trash", label: "Trash" },
] as const;
const LAYOUTS = [
  { value: "groups", label: "Groups" },
  { value: "flat", label: "One list" },
] as const;
const SORT_KEYS = ["name", "source", "tokens", "on"] as const;

type SortKey = (typeof SORT_KEYS)[number];
type Sort = { key: SortKey; desc: boolean };
type Layout = (typeof LAYOUTS)[number]["value"];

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

/** View choices that should survive closing the page. */
const VIEW_KEY = "my-bb.skills.view";
type View = { layout: Layout; sort: Sort; collapsed: string[] };
const DEFAULT_VIEW: View = {
  layout: "groups",
  sort: { key: "name", desc: false },
  collapsed: [],
};
function readView(): View {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
    if (saved === null || typeof saved !== "object") return DEFAULT_VIEW;
    const raw = saved as Record<string, unknown>;
    const sort = (raw.sort ?? {}) as Record<string, unknown>;
    const layout = LAYOUTS.find((item) => item.value === raw.layout)?.value;
    const key = SORT_KEYS.find((item) => item === sort.key);
    return {
      layout: layout ?? DEFAULT_VIEW.layout,
      sort: { key: key ?? "name", desc: sort.desc === true },
      collapsed: Array.isArray(raw.collapsed)
        ? raw.collapsed.filter((item): item is string => typeof item === "string")
        : [],
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

/** Fixed column widths, so the header lines up with every row. */
const COLS = {
  source: "hidden w-36 shrink-0 truncate sm:block",
  tokens: "w-14 shrink-0 text-right tabular-nums",
  star: "w-7 shrink-0",
  on: "flex w-9 shrink-0 justify-end",
};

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
  const manual = (skill: Row) =>
    "id" in skill && data.facts.get(skill.filePath)?.manualOnly === true;
  const cost = (skill: Row) => (manual(skill) ? 0 : countListing(skill));
  const total = (skills: Row[]) =>
    skills
      .filter((skill) => "id" in skill)
      .reduce((sum, skill) => sum + cost(skill), 0);
  const isShown = (skill: Row) => {
    if (source === "favorites") return data.favorites.has(favoriteKey(skill));
    const own = !("id" in skill) || isOwnSkill(skill);
    return source === (own ? "mine" : "plugins");
  };
  const matches = (skill: Row) =>
    `${skill.name} ${skill.description ?? ""}`.toLowerCase().includes(needle);
  const rows = [...data.off, ...data.on].filter(
    (skill) => isShown(skill) && matches(skill),
  );
  const { sort } = view;
  const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);
  const compare = (a: Row, b: Row) => {
    const result =
      sort.key === "tokens"
        ? cost(a) - cost(b)
        : sort.key === "source"
          ? sourceOf(a).localeCompare(sourceOf(b))
          : sort.key === "on"
            ? Number("id" in a) - Number("id" in b)
            : byName(a, b);
    return (sort.desc ? -result : result) || byName(a, b);
  };
  const groups = new Map<string, Row[]>();
  if (view.layout === "flat") {
    if (rows.length > 0) groups.set("", rows);
  } else {
    for (const skill of rows) {
      const root = sourceOf(skill);
      groups.set(root, [...(groups.get(root) ?? []), skill]);
    }
  }
  const linked = [...data.facts.values()].some((item) => item.github !== null);
  const act = (key: string, failure: string, work: () => Promise<unknown>) =>
    void run(key, failure, async () => {
      try {
        await work();
      } finally {
        await reload();
      }
    });
  const toggleSort = (key: SortKey) =>
    setView({
      sort:
        sort.key === key
          ? { key, desc: !sort.desc }
          : { key, desc: key === "tokens" || key === "on" },
    });
  const toggleGroup = (root: string) =>
    setView({
      collapsed: view.collapsed.includes(root)
        ? view.collapsed.filter((item) => item !== root)
        : [...view.collapsed, root],
    });
  const setFavorite = (skill: Row, on: boolean) =>
    act(`skill:${skill.filePath}`, "Could not change favorites", () =>
      rpc.call("set_favorite_skill", { key: favoriteKey(skill), on }),
    );
  return (
    <div className="space-y-4">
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
                label="Layout"
                options={LAYOUTS}
                value={view.layout}
                onChange={(layout) => setView({ layout })}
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
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
            <SortHeader
              label="Name"
              sortKey="name"
              sort={sort}
              onSort={toggleSort}
              className="min-w-0 flex-1"
            />
            {view.layout === "flat" ? (
              <SortHeader
                label="Source"
                sortKey="source"
                sort={sort}
                onSort={toggleSort}
                className={COLS.source}
              />
            ) : null}
            <SortHeader
              label="Tokens"
              sortKey="tokens"
              sort={sort}
              onSort={toggleSort}
              className={cn(COLS.tokens, "justify-end")}
            />
            <span className={COLS.star} />
            <SortHeader
              label="On"
              sortKey="on"
              sort={sort}
              onSort={toggleSort}
              className={COLS.on}
            />
          </div>
          {[...groups]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([root, skills]) => {
              const switchable = skills.filter(
                (skill) => !("id" in skill) || canSwitchSkill(skill),
              );
              const anyOn = switchable.some((skill) => "id" in skill);
              // A search shows every match, even in a folded group.
              const folded = needle === "" && view.collapsed.includes(root);
              const onCount = skills.filter((skill) => "id" in skill).length;
              return (
                <section key={root || "all"} className="border-b border-border last:border-b-0">
                  {root === "" ? null : (
                    <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5">
                      <button
                        type="button"
                        aria-expanded={!folded}
                        onClick={() => toggleGroup(root)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-xs font-medium"
                      >
                        <Icon
                          name="ChevronRight"
                          className={cn(
                            "size-3.5 shrink-0 text-muted-foreground transition-transform",
                            !folded && "rotate-90",
                          )}
                        />
                        <span className="truncate">{root}</span>
                        <span className="shrink-0 font-normal text-muted-foreground">
                          {source === "plugins"
                            ? skills.length
                            : `${onCount}/${skills.length}`}
                        </span>
                      </button>
                      <span
                        className={cn(COLS.tokens, "text-[11px] text-muted-foreground")}
                        title="Tokens in every thread from the skills here that are on"
                      >
                        {compactNumber.format(total(skills))}
                      </span>
                      <span className={COLS.star} />
                      <span className={COLS.on}>
                        {source === "mine" && needle === "" && switchable.length > 0 ? (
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
                      </span>
                    </div>
                  )}
                  {folded ? null : (
                    <ul
                      className={cn(
                        "divide-y divide-border",
                        root !== "" && "border-t border-border",
                      )}
                    >
                      {[...skills].sort(compare).map((skill) => (
                        <SkillRow
                          key={skill.filePath}
                          skill={skill}
                          source={view.layout === "flat" ? sourceOf(skill) : null}
                          tokens={manual(skill) ? null : countListing(skill)}
                          starred={data.favorites.has(favoriteKey(skill))}
                          facts={data.facts.get(skill.filePath)}
                          busy={busy !== null}
                          onOpen={() => setOpened(skill)}
                          onUpdate={() => setUpdating(skill.filePath)}
                          onStar={(on) => setFavorite(skill, on)}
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
                  )}
                </section>
              );
            })}
        </div>
      )}
      {opened === null ? null : (
        <OpenedSkill
          key={opened.filePath}
          skill={opened}
          facts={data.facts.get(opened.filePath)}
          manual={manual(opened)}
          starred={data.favorites.has(favoriteKey(opened))}
          busy={busy !== null}
          onClose={() => setOpened(null)}
          onSaved={reload}
          onStar={(on) => setFavorite(opened, on)}
          onTrash={() =>
            act(`skill:${opened.filePath}`, "Could not delete the skill", async () => {
              await rpc.call("trash_skill", { filePath: opened.filePath });
              toast.success(`${opened.name} moved to trash`);
              setOpened(null);
            })
          }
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

/** The skill's dialog, with the facts and actions that left the row. */
function OpenedSkill({
  skill,
  facts,
  manual,
  starred,
  busy,
  onClose,
  onSaved,
  onStar,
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
  onTrash: () => void;
}) {
  const on = "id" in skill;
  return (
    <SkillDialog
      skill={skill}
      onClose={onClose}
      onSaved={onSaved}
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

/** A column title that sorts the list; a second click reverses it. */
function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: Sort;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      aria-label={`Sort by ${label.toLowerCase()}`}
      aria-pressed={active}
      className={cn(
        "flex cursor-pointer items-center gap-0.5 hover:text-foreground",
        active && "text-foreground",
        className,
      )}
    >
      {label}
      {active ? <span aria-hidden>{sort.desc ? "↓" : "↑"}</span> : null}
    </button>
  );
}

/** One line per skill: the description and the rest are in its dialog. */
function SkillRow({
  skill,
  source,
  tokens,
  starred,
  facts,
  busy,
  onOpen,
  onUpdate,
  onStar,
  onSwitch,
}: {
  skill: Row;
  source: string | null;
  tokens: number | null;
  starred: boolean;
  facts: SkillFacts | undefined;
  busy: boolean;
  onOpen: () => void;
  onUpdate: () => void;
  onStar: (on: boolean) => void;
  onSwitch: (on: boolean) => void;
}) {
  const on = "id" in skill;
  return (
    <li className="group flex min-h-9 items-center gap-2 px-3 py-1 hover:bg-muted/40">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "min-w-0 flex-1 cursor-pointer truncate text-left text-sm",
          on ? "" : "text-muted-foreground",
        )}
      >
        {skill.name}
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
      {source === null ? null : (
        <span className={cn(COLS.source, "text-[11px] text-muted-foreground")}>
          {source}
        </span>
      )}
      <span className={cn(COLS.tokens, "text-[11px] text-muted-foreground")}>
        {tokens === null ? (
          <span title="Takes no context until you call it">manual</span>
        ) : (
          <span
            title={
              on
                ? "About this many tokens in every thread"
                : "About this many tokens in every thread when it is on"
            }
          >
            {compactNumber.format(tokens)}
          </span>
        )}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className={cn(
          COLS.star,
          "size-7",
          starred
            ? "text-foreground"
            : "text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-50",
        )}
        disabled={busy}
        aria-pressed={starred}
        aria-label={`Favorite ${skill.name}`}
        onClick={() => onStar(!starred)}
      >
        <Star filled={starred} />
      </Button>
      <span className={COLS.on}>
        {!on || canSwitchSkill(skill) ? (
          <Switch
            checked={on}
            disabled={busy}
            label={skill.name}
            onChange={onSwitch}
          />
        ) : null}
      </span>
    </li>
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
