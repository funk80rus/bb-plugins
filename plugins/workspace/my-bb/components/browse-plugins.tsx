import { useCallback, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  AskAgent,
  PluginIcon,
  SearchInput,
  Status,
  compactNumber,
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

type Catalog = ReturnType<typeof useSdk>["plugins"]["catalog"];
type Entry = Awaited<ReturnType<Catalog["search"]>>["results"][number];
type Plan = Awaited<ReturnType<Catalog["installPlan"]>>;

const PAGE_SIZE = 60;

/** `entry.official` is also set on bb's unreviewed community catalog. */
function isOfficial(entry: Entry): boolean {
  return entry.marketplace === "bb-official";
}

/** The exact code an install would fetch. */
function planSource(plan: Plan): string {
  if (plan.kind === "bundled") return "Included with bb";
  const source = plan.resolvedSource;
  return source.kind === "npm"
    ? `npm: ${source.package}@${source.resolvedVersion ?? source.range ?? source.tag ?? "latest"}`
    : `${source.url} @ ${source.resolvedTag ?? source.resolvedCommit ?? source.ref ?? source.range ?? "default branch"}`;
}

export function BrowsePlugins() {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [chosen, setChosen] = useState<Entry | null>(null);
  const { data, error, reload } = useLoad(
    useCallback(() => sdk.plugins.catalog.search({ query: "" }), [sdk]),
  );
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading the plugin store…
      </Status>
    );
  }
  const needle = query.trim().toLowerCase();
  const shown = data.results
    .filter(
      (entry) =>
        (category === "" || entry.categoryId === category) &&
        `${entry.displayName} ${entry.description} ${entry.publisherLabel} ${entry.author?.name ?? ""}`
          .toLowerCase()
          .includes(needle),
    )
    .sort(
      (a, b) =>
        Number(a.installed) - Number(b.installed) ||
        (b.installs ?? 0) - (a.installs ?? 0),
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Search plugins" value={query} onChange={setQuery} />
        <select
          aria-label="Category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          className="h-8 cursor-pointer rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <option value="">All categories</option>
          {data.categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.displayName}
            </option>
          ))}
        </select>
        <AskAgent
          label="New plugin"
          prompt={
            "Create a bb plugin for me and install it. When it works, log it with `bb my-bb log`.\n\nIt should: "
          }
        />
      </div>
      {shown.length === 0 ? (
        <Status>No matching plugins.</Status>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.slice(0, limit).map((entry) => (
            <li
              key={`${entry.marketplace}/${entry.entryId}`}
              className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-3"
            >
              <div className="flex items-center gap-3">
                <PluginIcon
                  icon={entry.icon}
                  shapeUrl={entry.iconTinted ? entry.iconUrl : null}
                  imageUrl={entry.iconTinted ? null : entry.iconUrl}
                />
                <span className="min-w-0 truncate text-sm">
                  {entry.displayName}
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                {entry.description}
              </p>
              <div className="mt-auto flex items-center gap-2 pt-3 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1 truncate">
                  {isOfficial(entry)
                    ? entry.publisherLabel
                    : (entry.author?.name ?? entry.publisherLabel)}
                  {entry.installs
                    ? ` · ${compactNumber.format(entry.installs)} installs`
                    : ""}
                </span>
                {entry.installed ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Manage ${entry.displayName}`}
                    onClick={() =>
                      navigate.experimental_toPluginManagement(entry.pluginId)
                    }
                  >
                    Manage
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Install ${entry.displayName}`}
                    disabled={
                      !entry.compatible ||
                      entry.conflictingInstallSource !== null
                    }
                    onClick={() => setChosen(entry)}
                  >
                    {entry.compatible ? "Install" : "Incompatible"}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {shown.length > limit ? (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setLimit(limit + PAGE_SIZE)}
          >
            Show more ({shown.length - limit} left)
          </Button>
        </div>
      ) : null}
      {chosen === null ? null : (
        <InstallDialog
          entry={chosen}
          onClose={() => setChosen(null)}
          onInstalled={reload}
        />
      )}
    </div>
  );
}

function InstallDialog({
  entry,
  onClose,
  onInstalled,
}: {
  entry: Entry;
  onClose: () => void;
  onInstalled: () => Promise<void>;
}) {
  const sdk = useSdk();
  const { busy, run } = useAction();
  const { entryId, marketplace } = entry;
  const { data: plan, error, reload } = useLoad(
    useCallback(
      () => sdk.plugins.catalog.installPlan({ entryId, marketplace }),
      [sdk, entryId, marketplace],
    ),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && busy === null) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Install {entry.displayName}?</DialogTitle>
          <DialogDescription>
            Plugins run with full access to your bb data.
            {isOfficial(entry) ? "" : " BB has not reviewed this one."}
          </DialogDescription>
        </DialogHeader>
        {plan === null ? (
          <Status error={error} onRetry={() => void reload()}>
            Checking the source…
          </Status>
        ) : (
          <p className="break-all text-sm text-muted-foreground">
            {plan.compatible ? planSource(plan) : plan.incompatibleReason}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy !== null} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={plan === null || !plan.compatible || busy !== null}
            onClick={() =>
              void run("install", "Could not install the plugin", async () => {
                if (plan === null) return;
                // bb refuses if the source moved since this dialog showed it.
                await sdk.plugins.catalog.install({
                  entryId,
                  marketplace,
                  ...(plan.kind === "marketplace"
                    ? { confirmedSource: plan.resolvedSource }
                    : {}),
                });
                toast.success(`${entry.displayName} installed`);
                onClose();
                await onInstalled();
              })
            }
          >
            {busy === null ? "Install" : "Installing…"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
