# Subagent models for BB

Choose which models from your providers agents may use for subagents. bb rejects any other model.

## Screenshots

![The Subagents page in My BB with four allowed models](./screenshots/subagent-models.jpg)

## What it does

- Keeps one list of allowed models for the whole bb. You edit it in [My BB](../my-bb) → **Agents → Subagents**; the page appears there while this plugin is on.
- When an agent starts a thread on a model that is not on the list, bb rejects the start and tells the agent which models it may use. A child thread started without a model takes its parent's, and that is checked too.
- Tells agents about the limit and gives them `bb subagents list`.
- While the list is empty, nothing is limited.

## What is not limited

- Threads you start in the app, automations, and chats that plugins open without a parent thread.
- Subagents that already work: they keep their model. An agent cannot move one to a model that is not on the list.
- The built-in subagents of Claude Code, Codex and Antigravity. They run inside the provider, and this plugin changes no provider settings.

bb records only where a start came from. A thread you start yourself with `bb thread spawn` in a terminal looks the same as an agent's and is limited too.

Turn the plugin off and the limit, the note to agents, the command and the page are gone. The list is kept for the next time you turn it on.

## Install

```sh
bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin subagent-models
```

## Develop

`npm install --include=dev`, `npm run typecheck`, `npm test`. The rule is in `lib/policy.ts`.
