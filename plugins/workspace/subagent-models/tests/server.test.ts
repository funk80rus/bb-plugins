import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createFakePluginHost,
  makeMessageDispatchHookContext,
  makeThreadResponse,
} from "@get-bb/plugin-sdk/testing";
import plugin from "../server.ts";

const LISTED = { providerId: "codex", model: "gpt-small", name: "Small" };

test("the list survives a reload and drives the check, the note and the command", async () => {
  const first = createFakePluginHost({
    pluginId: "subagent-models",
    sdk: {
      threads: {
        events: {
          // The shape bb answers with, cut to what the plugin reads.
          list: async () =>
            [{ type: "client/turn/requested", data: { execution: { model: "gpt-small" } } }] as never,
        },
      },
    },
  });
  await plugin(first.bb);
  assert.match((await first.harness.behavior.runCli(["list"])).stdout, /No limit/);
  await first.harness.behavior.callRpc("set_allowed", { ...LISTED, allowed: true });
  const { harness } = await first.harness.lifecycle.reload(plugin);
  assert.deepEqual(await harness.behavior.callRpc("allowed", null), [LISTED]);
  assert.match((await harness.behavior.runCli(["list"])).stdout, /--model gpt-small/);

  const { instructionProvider } = harness.registrations;
  assert.match(instructionProvider?.({ threadId: "t", projectId: "p" }) ?? "", /bb subagents list/);

  const context = makeMessageDispatchHookContext({
    thread: makeThreadResponse({ id: "thr_1", status: "idle" }),
    parentThreadId: "thr_parent",
    senderThreadId: "thr_parent",
    initiator: "agent",
    requestedExecution: { providerId: "codex", model: "gpt-big" },
  });
  const decide = async () => {
    const handler = harness.registrations.hooks["message.dispatch"];
    assert.ok(handler);
    return (await handler(context)).action;
  };
  assert.equal(await decide(), "reject");
  await harness.behavior.callRpc("set_allowed", { ...LISTED, allowed: false });
  assert.equal(await decide(), "proceed");
  await harness.lifecycle.dispose();
});
