import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { UrlLink, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { AuthorDto, EventDto, PersonDto, PluginDto } from "../server";
import { CrossroadsIcon, RefreshIcon, StarIcon } from "@/components/icons";
import { Avatar, PluginCard, PluginRow } from "@/components/plugin-card";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { PANEL, parseRoute, timeAgo, useOverview, useQuery, type Route } from "@/lib/hooks";
import { cn } from "@/lib/utils";

// ── Frame ──

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-5xl px-4 pb-10 pt-4 md:px-6">{children}</div>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground"
    >
      {children}
    </div>
  );
}

function Chips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-border p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-7 cursor-pointer rounded-md px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
            option.value === value && "bg-state-active text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function RefreshButton({ login }: { login?: string }) {
  const { data, rpc } = useOverview();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-8 text-muted-foreground"
      disabled={data?.refreshing}
      onClick={() => rpc.call("refresh", login ? { login } : {}).catch(() => undefined)}
    >
      <RefreshIcon className="size-3.5" spinning={data?.refreshing} />
      {data?.refreshing ? "Checking…" : "Check now"}
    </Button>
  );
}

function Grid({ plugins, showAuthor = true }: { plugins: PluginDto[]; showAuthor?: boolean }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
      {plugins.map((plugin) => (
        <PluginCard key={plugin.key} plugin={plugin} showAuthor={showAuthor} />
      ))}
    </div>
  );
}

// ── Welcome (nobody added yet) ──

function Welcome() {
  const navigate = useBbNavigate();
  const { rpc } = useOverview();
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const add = async () => {
    if (!value.trim()) return;
    setPending(true);
    try {
      const result = await rpc.call("add", { logins: [value] });
      for (const row of result.failed) toast.error(`${row.input}: ${row.error}`);
      if (result.added.length) setValue("");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="mx-auto mt-10 max-w-xl text-center">
      <CrossroadsIcon className="mx-auto size-10 text-muted-foreground" />
      <h2 className="mt-4 text-lg font-semibold">Where plugin makers meet</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Follow people by their GitHub login. Crossroads finds every bb plugin they make, in the store or still in
        progress, and shows what is new in one feed. The plugins stay in each author's own repository.
      </p>
      <form
        className="mt-6 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <Input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="GitHub login or profile link"
          aria-label="GitHub login"
          disabled={pending}
        />
        <Button type="submit" disabled={pending || !value.trim()}>
          Follow
        </Button>
      </form>
      <button
        type="button"
        className="mt-4 cursor-pointer text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        onClick={() => navigate.toPluginPanel(PANEL, { subPath: "discover" })}
      >
        Or browse the authors in the bb store
      </button>
    </div>
  );
}

// ── Feed ──

const VERB: Record<EventDto["kind"], string> = {
  published: "published",
  new: "made a new plugin",
  release: "released",
  listed: "got into the store:",
};

function verb(event: EventDto): string {
  const inProgress = event.plugin && event.plugin.status !== "listed";
  if (inProgress && event.kind === "published") return "is working on";
  if (inProgress && event.kind === "new") return "started";
  return VERB[event.kind];
}

function dayLabel(at: number): string {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

function FeedPage() {
  const navigate = useBbNavigate();
  const overview = useOverview();
  const { data, error } = useQuery((rpc) => rpc.call("feed", { limit: 200 }), []);
  // Keep "new" marks for this visit, then tell the server they were seen.
  const unreadIds = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (!data || unreadIds.current) return;
    unreadIds.current = new Set(data.events.filter((event) => event.unread).map((event) => event.id));
    if (unreadIds.current.size) {
      const timer = setTimeout(() => overview.rpc.call("markSeen", null).catch(() => undefined), 1500);
      return () => clearTimeout(timer);
    }
  }, [data, overview.rpc]);

  const people = useMemo(
    () => new Map((overview.data?.people ?? []).map((person) => [person.login.toLowerCase(), person])),
    [overview.data],
  );
  if (overview.data && overview.data.people.length === 0) return <Welcome />;

  const days: { label: string; events: EventDto[] }[] = [];
  for (const event of data?.events ?? []) {
    const label = dayLabel(event.at);
    const last = days[days.length - 1];
    if (last?.label === label) last.events.push(event);
    else days.push({ label, events: [event] });
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="flex-1" />
        <RefreshButton />
      </div>
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {!data ? (
        <Empty>Loading the feed…</Empty>
      ) : days.length === 0 ? (
        <Empty>
          {overview.data?.refreshing
            ? "Looking for their plugins…"
            : "Nothing here yet. New plugins and releases from these people will show up here."}
        </Empty>
      ) : (
        <div className="space-y-6">
          {days.map((day) => (
            <section key={day.label}>
              <h3 className="sticky top-0 z-10 -mx-1 mb-2 bg-background/90 px-1 py-1 text-xs font-medium text-muted-foreground backdrop-blur">
                {day.label}
              </h3>
              <ol className="space-y-3">
                {day.events.map((event) => {
                  const person = people.get(event.login.toLowerCase());
                  const fresh = unreadIds.current?.has(event.id) ?? event.unread;
                  return (
                    <li key={event.id} className="flex gap-3">
                      <button
                        type="button"
                        className="mt-0.5 shrink-0 cursor-pointer"
                        onClick={() => navigate.toPluginPanel(PANEL, { subPath: `u/${event.login}` })}
                        aria-label={event.login}
                      >
                        <Avatar
                          src={person?.avatarSrc ?? `/api/v1/plugins/crossroads/http/img?u=${encodeURIComponent(`https://github.com/${event.login}.png?size=96`)}`}
                          login={event.login}
                          className={cn("size-8", person?.isOrg && "rounded-md")}
                        />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">
                          <button
                            type="button"
                            className="cursor-pointer font-medium hover:underline"
                            onClick={() => navigate.toPluginPanel(PANEL, { subPath: `u/${event.login}` })}
                          >
                            {person?.name || event.login}
                          </button>{" "}
                          <span className="text-muted-foreground">{verb(event)}</span>{" "}
                          <span className="font-medium">{event.plugin?.name ?? event.name}</span>
                          {event.version && event.kind !== "published" ? (
                            <span className="font-mono text-xs text-muted-foreground"> v{event.version}</span>
                          ) : null}
                          <span className="ml-2 text-xs text-muted-foreground">{timeAgo(event.at)}</span>
                          {fresh ? (
                            <span className="ml-2 rounded-full bg-sidebar-primary px-1.5 py-px text-[10px] font-semibold uppercase text-sidebar-primary-foreground">
                              new
                            </span>
                          ) : null}
                        </p>
                        {event.plugin ? (
                          <div className="mt-1.5">
                            <PluginRow plugin={event.plugin} />
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

// ── Status filter (a person's page) ──

type Status = "all" | "store" | "progress";

function filterPlugins(plugins: PluginDto[], text: string, status: Status) {
  const needle = text.trim().toLowerCase();
  return plugins.filter(
    (plugin) =>
      (status === "all" ||
        (status === "store" ? plugin.status === "listed" : plugin.status !== "listed")) &&
      (!needle ||
        plugin.name.toLowerCase().includes(needle) ||
        plugin.description?.toLowerCase().includes(needle) ||
        plugin.people.some((login) => login.toLowerCase().includes(needle))),
  );
}

// ── Starred ──

function StarredPage() {
  const { data, error } = useQuery((rpc) => rpc.call("starred", null), []);
  return (
    <>
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {!data ? (
        <Empty>Loading…</Empty>
      ) : data.plugins.length === 0 ? (
        <Empty>
          <StarIcon className="mx-auto mb-2 size-5" />
          Star plugins you like or want to try: they collect here.
        </Empty>
      ) : (
        <Grid plugins={data.plugins} />
      )}
    </>
  );
}

// ── Discover ──

/** Follow, or (when already following) a "Following" button that unfollows. */
function FollowButton({ login, following }: { login: string; following: boolean }) {
  const { rpc } = useOverview();
  const [pending, setPending] = useState(false);
  const [hover, setHover] = useState(false);
  const run = (call: Promise<unknown>) => {
    setPending(true);
    call
      .catch((cause: unknown) => toast.error(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setPending(false));
  };
  return following ? (
    <Button
      size="sm"
      variant="secondary"
      className="h-8 min-w-24"
      disabled={pending}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={() => run(rpc.call("remove", { login }))}
    >
      {hover ? "Unfollow" : "Following"}
    </Button>
  ) : (
    <Button
      size="sm"
      variant="outline"
      className="h-8 min-w-24"
      disabled={pending}
      onClick={() => run(rpc.call("add", { logins: [login] }))}
    >
      Follow
    </Button>
  );
}

function DiscoverPage() {
  const navigate = useBbNavigate();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 200);
    return () => clearTimeout(timer);
  }, [query]);
  const { data, error } = useQuery(
    (rpc) => rpc.call("discover", debounced ? { query: debounced } : {}),
    [debounced],
  );
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search authors by name or login"
          aria-label="Search authors"
          className="h-9 max-w-sm"
        />
        <span className="text-xs text-muted-foreground">
          {data ? `${data.total} authors have plugins in the bb store` : null}
        </span>
      </div>
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {!data ? (
        <Empty>Loading the store…</Empty>
      ) : data.authors.length === 0 ? (
        <Empty>No author matches. You can still follow anyone by GitHub login from the sidebar.</Empty>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {data.authors.map((author: AuthorDto) => (
            <li key={author.login} className="flex items-center gap-3 px-4 py-2.5">
              <Avatar src={author.avatarSrc} login={author.login} className="size-8" />
              <button
                type="button"
                className="min-w-0 flex-1 cursor-pointer text-left"
                onClick={() => navigate.toPluginPanel(PANEL, { subPath: `u/${author.login}` })}
              >
                <span className="block truncate text-sm font-medium hover:underline">{author.name || author.login}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {author.login} · {author.plugins} plugin{author.plugins === 1 ? "" : "s"}
                  {author.latest ? ` · latest ${timeAgo(author.latest)}` : ""}
                </span>
              </button>
              <FollowButton login={author.login} following={author.following} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ── A person ──

function PersonHeader({ login, person }: { login: string; person: PersonDto | null }) {
  const avatar =
    person?.avatarSrc ??
    `/api/v1/plugins/crossroads/http/img?u=${encodeURIComponent(`https://github.com/${login}.png?size=96`)}`;
  return (
    <div className="mb-5 flex flex-wrap items-start gap-4">
      <Avatar src={avatar} login={login} className={cn("size-14", person?.isOrg && "rounded-xl")} />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-lg font-semibold">{person?.name || login}</h2>
        <UrlLink
          href={`https://github.com/${login}`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <Icon name="GithubLogo" className="size-3.5" />
          {login}
        </UrlLink>
        {person?.bio ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{person.bio}</p> : null}
        {person?.error ? <p className="mt-1 text-xs text-destructive">{person.error}</p> : null}
        {person?.checkedAt ? (
          <p className="mt-1 text-xs text-muted-foreground">Checked {timeAgo(person.checkedAt)}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <FollowButton login={person?.login ?? login} following={person !== null} />
        {person ? <RefreshButton login={person.login} /> : null}
      </div>
    </div>
  );
}

function PersonPage({ login }: { login: string }) {
  const { data, error } = useQuery((rpc) => rpc.call("person", { login }), [login]);
  const [status, setStatus] = useState<Status>("all");
  const plugins = filterPlugins(data?.plugins ?? [], "", status);
  return (
    <>
      <PersonHeader login={login} person={data?.person ?? null} />
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {data && data.plugins.some((plugin) => plugin.status !== "listed") ? (
        <div className="mb-3">
          <Chips
            value={status}
            options={[
              { value: "all", label: `All ${data.plugins.length}` },
              { value: "store", label: "In store" },
              { value: "progress", label: "In progress" },
            ]}
            onChange={setStatus}
          />
        </div>
      ) : null}
      {!data ? (
        <Empty>Loading…</Empty>
      ) : plugins.length === 0 ? (
        <Empty>
          {data.person && !data.person.checkedAt
            ? "Looking for their plugins…"
            : "No bb plugins found. A plugin shows up here once its GitHub repository has the bb-plugin topic."}
        </Empty>
      ) : (
        <Grid plugins={plugins} showAuthor={false} />
      )}
    </>
  );
}

// ── Panel ──

export function CrossroadsPage({ subPath }: { subPath: string }) {
  const route = parseRoute(subPath);
  return (
    <Frame>
      <TokenHint />
      {route.page === "feed" ? (
        <FeedPage />
      ) : route.page === "starred" ? (
        <StarredPage />
      ) : route.page === "discover" ? (
        <DiscoverPage />
      ) : (
        <PersonPage key={route.login} login={route.login} />
      )}
    </Frame>
  );
}

/** Shown only when GitHub's anonymous limit got in the way. */
function TokenHint() {
  const navigate = useBbNavigate();
  const { data } = useOverview();
  const limited = data?.people.some((person) => person.error?.includes("rate limit"));
  if (!data || data.hasToken || !limited) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
      <span className="flex-1 text-muted-foreground">
        GitHub allows 60 requests an hour without a token, so some people were not checked. Plugins in the store
        still show.
      </span>
      <Button
        size="sm"
        variant="outline"
        className="h-7"
        onClick={() => navigate.experimental_toSettings()}
      >
        Add a GitHub token
      </Button>
    </div>
  );
}

const TITLES: Record<Exclude<Route["page"], "person">, string> = {
  feed: "Feed",
  starred: "Starred",
  discover: "Discover authors",
};

export function CrossroadsTitle({ subPath }: { subPath: string }) {
  const route = parseRoute(subPath);
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
      <CrossroadsIcon className="size-4 shrink-0" />
      <span className="truncate">{route.page === "person" ? route.login : TITLES[route.page]}</span>
    </span>
  );
}

