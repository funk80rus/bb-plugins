import { useCallback, useEffect, useState } from "react";
import { UrlLink, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { InstallFromGithub } from "@/components/github-skills";
import { SkillCheck, useSkillCheck } from "@/components/skill-check";
import {
  AskAgent,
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
import { loadAllSkills } from "@/lib/load-skills";

type Registry = ReturnType<typeof useSdk>["skills"]["registry"];
type RegistrySkill = Awaited<ReturnType<Registry["search"]>>["skills"][number];

const PAGE_SIZE = 24;

export function BrowseSkills() {
  const sdk = useSdk();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState<RegistrySkill | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, error, reload } = useLoad(
    useCallback(
      async () => {
        const found = await sdk.skills.registry.search({
          page,
          perPage: PAGE_SIZE,
          ...(query === "" ? {} : { query }),
        });
        return { ...found, query, page };
      },
      [sdk, query, page],
    ),
  );
  // Search results come without summaries; they load separately and may fail.
  const ids = data?.skills.map((skill) => skill.id).join("\n") ?? "";
  const { data: summaries } = useLoad(
    useCallback(async () => {
      if (ids === "") return new Map<string, string | null>();
      const { entries } = await sdk.skills.registry.entries({
        registrySkillIds: ids.split("\n"),
      });
      return new Map(entries.map((entry) => [entry.id, entry.summary]));
    }, [sdk, ids]),
  );
  const installed = useLoad(
    useCallback(
      async () =>
        new Set((await loadAllSkills(sdk)).map((skill) => skill.registrySkillId)),
      [sdk],
    ),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Search skills.sh" value={text} onChange={setText} />
        <InstallFromGithub />
        <AskAgent
          label="New skill"
          prompt={
            "Create a bb skill for me. When it works, log it with `bb my-bb log`.\n\nIt should: "
          }
        />
      </div>
      {error !== null ||
      data === null ||
      data.query !== query ||
      data.page !== page ? (
        <Status error={error} onRetry={() => void reload()}>
          Loading skills…
        </Status>
      ) : data.skills.length === 0 ? (
        <Status>No matching skills.</Status>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {data.skills.map((skill) => (
              <li
                key={skill.id}
                className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-3"
              >
                <button
                  type="button"
                  onClick={() => setChosen(skill)}
                  className="max-w-full cursor-pointer truncate text-left text-sm hover:underline"
                >
                  {skill.name}
                </button>
                <p className="mt-1 line-clamp-2 min-h-8 text-xs text-muted-foreground">
                  {skill.summary ?? summaries?.get(skill.id)}
                </p>
                <div className="mt-auto flex items-center gap-2 pt-3 text-xs text-muted-foreground">
                  <span className="min-w-0 flex-1 truncate">
                    {skill.source} · {compactNumber.format(skill.installs)}{" "}
                    installs
                  </span>
                  {installed.data?.has(skill.id) ? (
                    <span>Installed</span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Review and install ${skill.name}`}
                      onClick={() => setChosen(skill)}
                    >
                      Install
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {page > 0 || data.pagination.hasMore ? (
            <div className="flex items-center justify-center gap-3">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {page + 1}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={!data.pagination.hasMore}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
      {chosen === null ? null : (
        <RegistryDialog
          skill={chosen}
          installed={installed.data?.has(chosen.id) ?? false}
          onClose={() => setChosen(null)}
          onInstalled={installed.reload}
        />
      )}
    </div>
  );
}

/** Shows what the skill tells agents before it is installed. */
function RegistryDialog({
  skill,
  installed,
  onClose,
  onInstalled,
}: {
  skill: RegistrySkill;
  installed: boolean;
  onClose: () => void;
  onInstalled: () => Promise<void>;
}) {
  const sdk = useSdk();
  const { busy, run } = useAction();
  const { source, skillId } = skill;
  const { data, error, reload } = useLoad(
    useCallback(
      () => sdk.skills.registry.detail({ source, skillId }),
      [sdk, source, skillId],
    ),
  );
  const check = useSkillCheck({ kind: "registry", source, skillId });
  const files = data?.files ?? [];
  const main = files.find((file) => /(^|\/)SKILL\.md$/i.test(file.path));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && busy === null) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{skill.name}</DialogTitle>
          <DialogDescription>
            From {source}. Every agent in bb will be able to use it, so check
            its instructions first.
          </DialogDescription>
        </DialogHeader>
        {installed ? null : <SkillCheck check={check} />}
        {data === null ? (
          <Status error={error} onRetry={() => void reload()}>
            Loading instructions…
          </Status>
        ) : main === undefined ? (
          <Status>No preview available. Check it on skills.sh.</Status>
        ) : (
          <pre
            tabIndex={0}
            className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-border p-3 font-mono text-xs"
          >
            {main.contents}
          </pre>
        )}
        {files.length > 1 ? (
          <p className="break-words text-xs text-muted-foreground">
            Files:{" "}
            {files
              .slice(0, 20)
              .map((file) => file.path)
              .join(", ")}
            {files.length > 20 ? ` and ${files.length - 20} more` : ""}
          </p>
        ) : null}
        <DialogFooter className="items-center">
          <UrlLink href={skill.url} className="text-sm hover:underline">
            View on skills.sh
          </UrlLink>
          <Button
            variant={check.warned && !installed ? "outline" : "default"}
            disabled={installed || busy !== null || check.running}
            onClick={() =>
              void run("install", "Could not install the skill", async () => {
                await sdk.skills.registry.install({ registrySkillId: skill.id });
                toast.success(`${skill.name} installed`);
                onClose();
                await onInstalled();
              })
            }
          >
            {installed
              ? "Installed"
              : busy === null
                ? check.warned
                  ? "Install anyway"
                  : "Install"
                : "Installing…"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
