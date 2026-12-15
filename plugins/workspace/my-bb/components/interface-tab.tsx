import { useCallback, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { GeneralChanges } from "@/components/interface-changes";
import { Section, Status, useAction, useLoad } from "@/components/shared";
import { Button } from "@/components/ui/button";

const INSTRUCTIONS_PLUGIN = "custom-instructions";

export function InterfaceTab() {
  const sdk = useSdk();
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const plugins = await sdk.plugins.list();
      const instructionsOn = plugins.plugins.some(
        (plugin) => plugin.id === INSTRUCTIONS_PLUGIN && plugin.enabled,
      );
      const settings = instructionsOn
        ? await sdk.plugins.getSettings({ pluginId: INSTRUCTIONS_PLUGIN })
        : null;
      const instructions = settings?.values.instructions;
      return {
        instructions:
          settings === null
            ? null
            : typeof instructions === "string"
              ? instructions
              : "",
      };
    }, [sdk]),
  );
  if (data === null) {
    return (
      <Status error={error} onRetry={() => void reload()}>
        Loading interface settings…
      </Status>
    );
  }
  return (
    <div className="space-y-6">
      <GeneralChanges />
      <Section title="Custom instructions for agents">
        {data.instructions === null ? (
          <Status>Turn on the Custom instructions plugin to edit these.</Status>
        ) : (
          <Instructions saved={data.instructions} onSaved={reload} />
        )}
      </Section>
    </div>
  );
}

function Instructions({
  saved,
  onSaved,
}: {
  saved: string;
  onSaved: () => Promise<void>;
}) {
  const sdk = useSdk();
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <textarea
        aria-label="Custom instructions for agents"
        value={draft ?? saved}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="Added to every agent's instructions on this bb"
        rows={5}
        className="w-full resize-y rounded-md border border-input bg-transparent p-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
      <div className="flex justify-end">
        <Button
          size="sm"
          disabled={draft === null || draft === saved || busy !== null}
          onClick={() =>
            void run("save", "Could not save the instructions", async () => {
              if (draft === null) return;
              await sdk.plugins.updateSettings({
                pluginId: INSTRUCTIONS_PLUGIN,
                values: { instructions: draft },
              });
              await onSaved();
              setDraft(null);
              toast.success("Instructions saved");
            })
          }
        >
          Save
        </Button>
      </div>
    </div>
  );
}
