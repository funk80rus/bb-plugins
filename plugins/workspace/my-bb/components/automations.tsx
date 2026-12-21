import { useCallback } from "react";
import {
  useBbNavigate,
  useRealtime,
  useRpc,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { z } from "zod";
import type { rpcContract } from "../server";
import {
  AskAgent,
  List,
  Status,
  Switch,
  useAction,
  useLoad,
} from "@/components/shared";
import {
  AutomationSettings,
  executionSchema,
  triggerSchema,
} from "@/components/automation-settings";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

// bb's own Automations plugin keeps and runs them; this page shows them and
// changes their model and interval.
export const AUTOMATIONS = "automations";
const PANEL = "/plugins/automations/automations";

// Damaged records carry a name but no schedule or run fields.
export const overviewSchema = z.object({
  automations: z.array(
    z.object({
      automation: z.object({
        id: z.string(),
        projectId: z.string(),
        name: z.string(),
        problem: z.string().optional(),
        enabled: z.boolean().optional(),
        nextRunAt: z.number().nullish(),
        lastRunAt: z.number().nullish(),
        lastRunStatus: z
          .enum(["running", "succeeded", "failed", "skipped"])
          .nullish(),
        lastRunThreadId: z.string().nullish(),
        lastError: z.string().nullish(),
        trigger: triggerSchema.optional(),
        execution: executionSchema.optional(),
      }),
      project: z.object({ name: z.string() }),
    }),
  ),
});
type Automation = z.infer<
  typeof overviewSchema
>["automations"][number]["automation"];

const STATUS_TEXT = {
  running: "running now",
  succeeded: "done",
  failed: "failed",
  skipped: "nothing to do",
};

const time = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function runText(automation: Automation, afterUpdate: boolean): string {
  const parts = [];
  if (afterUpdate) parts.push("Runs after every bb update");
  if (automation.enabled && !afterUpdate && automation.nextRunAt) {
    parts.push(`Next run ${time.format(automation.nextRunAt)}`);
  }
  if (automation.lastRunAt && automation.lastRunStatus) {
    parts.push(
      `Last run ${time.format(automation.lastRunAt)}: ${STATUS_TEXT[automation.lastRunStatus]}`,
    );
  }
  return parts.join(" · ") || "Has not run yet";
}

export function Automations() {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const { busy, run } = useAction();
  const { data, error, reload } = useLoad(
    useCallback(
      async () => {
        const [overview, { automationIds }] = await Promise.all([
          sdk.plugins.callRpc({
            pluginId: AUTOMATIONS,
            method: "automations_overview",
            input: null,
            outputSchema: overviewSchema,
          }),
          rpc.call("after_update"),
        ]);
        return { ...overview, afterUpdate: automationIds };
      },
      [sdk, rpc],
    ),
  );
  useRealtime("changed", () => void reload());
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading automations…
      </Status>
    );
  }

  const act = (
    { id, projectId }: Automation,
    action: "pause" | "resume" | "run",
    failure: string,
  ) =>
    run(id, failure, async () => {
      await sdk.plugins.callRpc({
        pluginId: AUTOMATIONS,
        method: `automations_${action}`,
        input: { projectId, automationId: id },
        outputSchema: z.unknown(),
      });
      if (action === "run") toast.success("Run started");
      await reload();
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Tasks bb runs for you on its own.
        </p>
        <div className="flex gap-2">
          <AskAgent
            label="New automation"
            prompt={
              "Create a bb automation for me. Use the automations skill and the my-bb skill (a script that starts agent threads takes its model from My BB). When it works, log it with `bb my-bb log`.\n\nWhat it should do, and when: "
            }
          />
          <Button variant="outline" size="sm" asChild>
            <a href={PANEL}>
              <Icon name="Settings" className="size-4" />
              Manage
            </a>
          </Button>
        </div>
      </div>
      {data.automations.length === 0 ? (
        <Status>No automations yet.</Status>
      ) : (
        <List>
          {data.automations.map(({ automation, project }) => {
            const { id, projectId, name, enabled, lastRunThreadId } =
              automation;
            return (
              <li key={id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <a
                    href={`${PANEL}/${projectId}/${id}`}
                    className="break-words text-sm hover:underline"
                  >
                    {name}
                  </a>
                  <div className="mt-0.5 break-words text-xs text-muted-foreground">
                    {project.name}
                    {" · "}
                    {automation.problem
                      ? "Needs repair: open it to fix"
                      : runText(automation, data.afterUpdate.includes(id))}
                    {lastRunThreadId ? (
                      <>
                        {" · "}
                        <a
                          href={navigate.experimental_threadHref(
                            lastRunThreadId,
                          )}
                          className="hover:underline"
                        >
                          Open thread
                        </a>
                      </>
                    ) : null}
                  </div>
                  {automation.lastRunStatus === "failed" &&
                  automation.lastError ? (
                    <div className="mt-0.5 line-clamp-2 break-words text-xs text-destructive">
                      {automation.lastError}
                    </div>
                  ) : null}
                  {automation.problem ? null : (
                    <AutomationSettings
                      automation={automation}
                      onSaved={reload}
                    />
                  )}
                </div>
                {automation.problem ? null : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      aria-label={`Run ${name} now`}
                      onClick={() =>
                        void act(automation, "run", `Could not run ${name}`)
                      }
                    >
                      Run now
                    </Button>
                    <Switch
                      checked={enabled === true}
                      disabled={busy !== null}
                      label={name}
                      onChange={(on) =>
                        void act(
                          automation,
                          on ? "resume" : "pause",
                          `Could not turn ${name} ${on ? "on" : "off"}`,
                        )
                      }
                    />
                  </>
                )}
              </li>
            );
          })}
        </List>
      )}
    </div>
  );
}
