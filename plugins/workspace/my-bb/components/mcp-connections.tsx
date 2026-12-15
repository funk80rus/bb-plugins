import { useCallback, useEffect, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { z } from "zod";
import {
  AskAgent,
  List,
  Status,
  Switch,
  useAction,
  useLoad,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

// bb's own "MCP connections" plugin keeps the list; this page only shows it.
const GATEWAY = "bb--mcp-gateway";

const connectionSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  enabled: z.boolean(),
  homeProjectId: z.string().nullable(),
  projects: z.array(z.object({ projectId: z.string(), enabled: z.boolean() })),
});
const listSchema = z.object({
  connections: z.array(connectionSchema),
  projects: z.array(z.object({ id: z.string(), name: z.string() })),
});
const testSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), toolCount: z.number() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(["needs_sign_in", "unreachable"]),
  }),
]);
type Connection = z.infer<typeof connectionSchema>;
type Test = z.infer<typeof testSchema>;

function testText(test: Test | undefined): string {
  if (test === undefined) return "Checking…";
  if (test.ok) return `${test.toolCount} tools`;
  return test.reason === "needs_sign_in" ? "Needs sign-in" : "Not reachable";
}

export function McpConnections() {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const { busy, run } = useAction();
  const [tests, setTests] = useState<Record<string, Test>>({});
  const { data, error, reload } = useLoad(
    useCallback(
      () =>
        sdk.plugins.callRpc({
          pluginId: GATEWAY,
          method: "connections.list",
          input: null,
          outputSchema: listSchema,
        }),
      [sdk],
    ),
  );

  const enabledIds = (data?.connections ?? [])
    .filter((connection) => connection.enabled)
    .map((connection) => connection.id)
    .join(" ");
  useEffect(() => {
    let current = true;
    setTests({});
    for (const id of enabledIds.split(" ").filter(Boolean)) {
      sdk.plugins
        .callRpc({
          pluginId: GATEWAY,
          method: "connections.test",
          input: { connection: id },
          outputSchema: testSchema,
        })
        .catch((): Test => ({ ok: false, reason: "unreachable" }))
        .then((test) => {
          if (current) setTests((all) => ({ ...all, [id]: test }));
        });
    }
    return () => {
      current = false;
    };
  }, [sdk, enabledIds]);

  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading MCP servers…
      </Status>
    );
  }

  const projectName = (id: string) =>
    data.projects.find((project) => project.id === id)?.name ?? "a project";
  /** Where the connection differs from its switch, if anywhere. */
  const scope = ({ homeProjectId, enabled, projects }: Connection) => {
    if (homeProjectId !== null) return `Only in ${projectName(homeProjectId)}`;
    const names = projects
      .filter((project) => project.enabled !== enabled)
      .map((project) => projectName(project.projectId));
    if (names.length === 0) return null;
    return `${enabled ? "Off" : "Still on"} in ${names.join(", ")}`;
  };
  const connections = [...data.connections].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          MCP servers connected to bb, for every agent.
        </p>
        <div className="flex gap-2">
          <AskAgent
            label="New server"
            prompt={
              "Connect an MCP server to bb. If it runs as a local command, add it to ~/.agents/mcp first (see the README there).\n\nServer: "
            }
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate.experimental_toPluginManagement(GATEWAY)}
          >
            <Icon name="Settings" className="size-4" />
            Manage
          </Button>
        </div>
      </div>
      {connections.length === 0 ? (
        <Status>No MCP servers connected yet.</Status>
      ) : (
        <List>
          {connections.map((connection) => (
            <li
              key={connection.id}
              className="flex items-center gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="break-words text-sm">{connection.name}</div>
                <div className="mt-0.5 break-all text-xs text-muted-foreground">
                  {[connection.url, scope(connection)]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {connection.enabled ? testText(tests[connection.id]) : "Off"}
              </span>
              <Switch
                checked={connection.enabled}
                disabled={busy !== null}
                label={connection.name}
                onChange={(enabled) =>
                  void run(
                    connection.id,
                    `Could not turn ${connection.name} ${enabled ? "on" : "off"}`,
                    async () => {
                      await sdk.plugins.callRpc({
                        pluginId: GATEWAY,
                        method: "connections.update",
                        input: {
                          connection: connection.id,
                          update: { enabled },
                        },
                        outputSchema: z.object({
                          connection: connectionSchema,
                        }),
                      });
                      await reload();
                    },
                  )
                }
              />
            </li>
          ))}
        </List>
      )}
    </div>
  );
}
