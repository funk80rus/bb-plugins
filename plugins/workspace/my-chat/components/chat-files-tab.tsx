import { useCallback, useEffect, useMemo, useState } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import { sessionId } from "@/components/chat-page";
import { RefreshIcon } from "@/components/icons";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

interface FileEntry {
  name: string;
  path: string;
}

interface FilesPayload {
  rootPath: string | null;
  hostId: string | null;
  environmentId: string | null;
  files: FileEntry[];
  truncated: boolean;
}

function relativePath(fullPath: string, rootPath: string | null): string {
  if (!rootPath) return fullPath;
  const prefix = rootPath.endsWith("/") ? rootPath : `${rootPath}/`;
  return fullPath.startsWith(prefix) ? fullPath.slice(prefix.length) : fullPath;
}

function folderOf(relPath: string): string {
  const idx = relPath.lastIndexOf("/");
  return idx === -1 ? "" : relPath.slice(0, idx);
}

function baseName(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? p : p.slice(idx + 1);
}

export function ChatFilesTab({ subPath }: { subPath: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const threadId = sessionId(subPath);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<FilesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (search: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await rpc.call("sessionFiles", {
          threadId,
          ...(search.trim() ? { query: search.trim() } : {}),
        });
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [rpc, threadId],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(query);
    }, query ? 150 : 0);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  const grouped = useMemo(() => {
    if (!data) return [];
    const byFolder = new Map<string, { rel: string; entry: FileEntry }[]>();
    for (const entry of data.files) {
      const rel = relativePath(entry.path, data.rootPath);
      const dir = folderOf(rel);
      const list = byFolder.get(dir) ?? [];
      list.push({ rel, entry });
      byFolder.set(dir, list);
    }
    return [...byFolder.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dir, items]) => ({
        dir,
        items: items.sort((a, b) => a.rel.localeCompare(b.rel)),
      }));
  }, [data]);

  const openFile = (entry: FileEntry) => {
    if (!data?.hostId) return;
    if (data.environmentId && data.rootPath) {
      const rel = relativePath(entry.path, data.rootPath);
      if (rel !== entry.path) {
        navigate.experimental_openFilePreview({
          target: {
            kind: "workspace",
            environmentId: data.environmentId,
            path: rel,
          },
          location: null,
        });
        return;
      }
    }
    navigate.experimental_openFilePreview({
      target: {
        kind: "host",
        hostId: data.hostId,
        path: entry.path,
      },
      location: null,
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
        <div className="relative flex-1">
          <Icon
            name="Search"
            className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter files..."
            aria-label="Filter files"
            className="h-7 w-full rounded-md border border-border bg-muted/40 pl-7 pr-2 text-xs outline-none placeholder:text-muted-foreground focus:border-ring focus:bg-background"
          />
        </div>
        <button
          type="button"
          onClick={() => void load(query)}
          title="Refresh files"
          aria-label="Refresh files"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <RefreshIcon className={cn("size-3.5", loading && "animate-spin")} />
        </button>
      </div>

      {data?.rootPath ? (
        <div
          className="truncate border-b border-border/60 bg-muted/20 px-3 py-1 text-[11px] text-muted-foreground"
          title={data.rootPath}
        >
          {data.rootPath}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
        {error ? (
          <p className="px-2 py-3 text-xs text-destructive">{error}</p>
        ) : loading && !data ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">Loading files…</p>
        ) : !data?.rootPath ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            No workspace folder configured for this session.
          </p>
        ) : grouped.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            {query.trim() ? "No matching files." : "Folder is empty."}
          </p>
        ) : (
          <div className="space-y-2">
            {grouped.map(({ dir, items }) => (
              <div key={dir || "__root__"}>
                {dir ? (
                  <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <Icon name="Folder" className="size-3 shrink-0" />
                    <span className="truncate">{dir}</span>
                  </div>
                ) : null}
                <ul className="space-y-0.5">
                  {items.map(({ rel, entry }) => (
                    <li key={entry.path}>
                      <button
                        type="button"
                        onClick={() => openFile(entry)}
                        title={rel}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-foreground hover:bg-accent"
                      >
                        <Icon
                          name="FileText"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        <span className="truncate">{baseName(rel)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {data.truncated ? (
              <p className="px-2 py-1 text-[11px] text-muted-foreground">
                Showing first {data.files.length} files. Refine the filter to narrow down.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
