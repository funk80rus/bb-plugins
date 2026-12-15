import { useState, type FormEvent, type ReactNode } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { PersonDto } from "../server";
import { CheckIcon, CopyIcon, StarIcon, UsersIcon } from "@/components/icons";
import { Avatar } from "@/components/plugin-card";
import { Icon } from "@/components/ui/icon";
import { PANEL, parseRoute, routePath, useOverview, type Route } from "@/lib/hooks";
import { cn } from "@/lib/utils";

const rowClass =
  "flex h-[var(--bb-sidebar-row-height)] w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring max-md:pointer-coarse:h-[var(--bb-sidebar-row-height-coarse)]";

function Count({ value, strong }: { value: number; strong?: boolean }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        "ml-auto shrink-0 rounded-full px-1.5 text-[11px] tabular-nums",
        strong ? "bg-sidebar-primary text-sidebar-primary-foreground" : "text-muted-foreground",
      )}
    >
      {value}
    </span>
  );
}

function NavRow({
  route,
  current,
  icon,
  label,
  count,
  strong,
}: {
  route: Route;
  current: Route;
  icon: ReactNode;
  label: string;
  count?: number;
  strong?: boolean;
}) {
  const navigate = useBbNavigate();
  const active = routePath(route) === routePath(current);
  return (
    <button
      type="button"
      className={cn(rowClass, active && "bg-sidebar-accent font-medium")}
      aria-current={active ? "page" : undefined}
      onClick={() => navigate.toPluginPanel(PANEL, { subPath: routePath(route) })}
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <Count value={count ?? 0} strong={strong} />
    </button>
  );
}

function AddPerson({ onDone }: { onDone: () => void }) {
  const { rpc } = useOverview();
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim() || pending) return;
    setPending(true);
    try {
      const result = await rpc.call("add", { logins: [value] });
      for (const row of result.failed) toast.error(`${row.input}: ${row.error}`);
      if (result.added.length) {
        setValue("");
        onDone();
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  };
  return (
    <form onSubmit={submit} className="px-1 pb-1">
      <input
        autoFocus
        value={value}
        disabled={pending}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onDone();
        }}
        onBlur={() => {
          if (!value.trim()) onDone();
        }}
        placeholder="GitHub login or link"
        aria-label="Follow someone"
        className="h-8 w-full rounded-md border border-sidebar-border bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground focus:border-sidebar-ring"
      />
    </form>
  );
}

function PersonRow({ person, current }: { person: PersonDto; current: Route }) {
  const navigate = useBbNavigate();
  const active = current.page === "person" && current.login.toLowerCase() === person.login.toLowerCase();
  return (
    <button
      type="button"
      className={cn(rowClass, active && "bg-sidebar-accent font-medium")}
      aria-current={active ? "page" : undefined}
      title={person.error ?? person.name ?? person.login}
      onClick={() => navigate.toPluginPanel(PANEL, { subPath: `u/${person.login}` })}
    >
      <Avatar src={person.avatarSrc} login={person.login} className={cn(person.isOrg && "rounded-md")} />
      <span className="min-w-0 flex-1 truncate">{person.name || person.login}</span>
      {person.error ? (
        <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-label="Last check failed" />
      ) : null}
      {person.fresh ? (
        <Count value={person.fresh} strong />
      ) : (
        <span className="ml-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
          {person.plugins || ""}
        </span>
      )}
    </button>
  );
}

function Following({ people, current }: { people: PersonDto[]; current: Route }) {
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  const share = () => {
    const command = `bb crossroads add ${people.map((p) => p.login).join(" ")}`;
    void navigator.clipboard.writeText(command).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      toast.success("Copied. Whoever runs it follows the same people.");
    });
  };
  return (
    <div className="mt-3">
      <div className="group flex h-7 items-center gap-1 px-2 text-xs font-medium text-muted-foreground">
        <span className="flex-1 truncate">Following</span>
        {people.length ? (
          <button
            type="button"
            className="flex size-6 cursor-pointer items-center justify-center rounded-md opacity-0 hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
            title="Copy a command that follows the same people"
            aria-label="Share the people you follow"
            onClick={share}
          >
            {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
          </button>
        ) : null}
        <button
          type="button"
          className="flex size-6 cursor-pointer items-center justify-center rounded-md hover:bg-sidebar-accent hover:text-foreground"
          title="Follow someone"
          aria-label="Follow someone"
          onClick={() => setAdding(true)}
        >
          <Icon name="Plus" className="size-3.5" />
        </button>
      </div>
      {adding ? <AddPerson onDone={() => setAdding(false)} /> : null}
      {people.map((person) => (
        <PersonRow key={person.login} person={person} current={current} />
      ))}
      {!people.length && !adding ? (
        <button type="button" className={cn(rowClass, "text-muted-foreground")} onClick={() => setAdding(true)}>
          <span className="flex size-4 shrink-0 items-center justify-center">
            <Icon name="Plus" className="size-3.5" />
          </span>
          Follow someone
        </button>
      ) : null}
    </div>
  );
}

/** Replaces the thread list while Crossroads is open. */
export function CrossroadsSidebar({ subPath }: { subPath: string }) {
  const current = parseRoute(subPath);
  const { data } = useOverview();
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3 pt-1">
      <NavRow
        route={{ page: "feed" }}
        current={current}
        icon={<Icon name="News01" className="size-4" />}
        label="Feed"
        count={data?.unread}
        strong
      />
      <NavRow
        route={{ page: "starred" }}
        current={current}
        icon={<StarIcon className="size-4" />}
        label="Starred"
        count={data?.starred}
      />
      <NavRow
        route={{ page: "discover" }}
        current={current}
        icon={<UsersIcon className="size-4" />}
        label="Discover authors"
      />
      <Following people={data?.people ?? []} current={current} />
    </div>
  );
}
