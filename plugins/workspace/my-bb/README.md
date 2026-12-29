# My BB

Sidebar page with your whole bb setup.

- `server.ts`: change log, notes, setup export, and the `bb my-bb` CLI.
- `components/`: the page and its sidebar (`sections.tsx`). Plugins, skills,
  themes and layout are read and changed through the bb SDK.
- `lib/mcp-updates.ts`, `components/mcp-updates.tsx`: versions of the local MCP
  servers in `~/.agents/mcp` (git tags or PyPI, checked at most every 6 hours),
  `bb my-bb mcp-updates`, and an "MCP servers" section drawn into bb's own
  update card (`[data-testid="sidebar-update-card"]`); when bb has nothing to
  update, a footer button with the same card stands in. Its button starts one
  agent thread (RPC `update_mcp`) for all outdated servers.
  Setting `mcpUpdatesCard` switches it; `mcpUpdatesProject` picks the project
  the update thread runs in (Personal when empty) and
  `mcpUpdatesModel` its model (`<provider id>/<model id>`). The section is plain DOM: a React
  portal's events would make bb's hover card think the pointer left it.
- `components/update-card-hover.tsx`: keeps bb's update card open on the way
  from its footer button (a measured `::after` of the card covers the button
  and the gap). Setting `updateCardHoverZone`.
- `components/steady-model-list.tsx`: works around a loop in Model Favorites
  0.1.0 that makes bb's model lists flicker since bb 0.52. Setting
  `steadyModelList`.
- `lib/codex-resets.ts`, `components/codex-reset.tsx`: a "Reset limits" row
  under the Codex account in bb's Provider usage card, shown only while Codex
  has a rate-limit reset credit. The server asks a short-lived `codex app-server`
  (`account/rateLimits/read`, cached 5 minutes; RPC `codex_resets`) and spends
  a credit with `account/rateLimitResetCredit/consume` (RPC `use_codex_reset`).
  The button asks for a second click before it spends one. Setting
  `codexResetButton`. Other providers have no reset Codex-style API, so they get
  no button.
- `components/mcp-connections.tsx`: the MCP servers connected to bb, read and
  switched through the RPC of bb's own MCP connections plugin.
- `components/automations.tsx`: the same for bb's own Automations plugin.
  `components/automation-settings.tsx` changes an automation's model and
  permission mode (bb's own pickers) and its "every N minutes or hours" interval (`lib/interval.ts`
  turns it into cron). A script automation gets its model through the
  `BB_AUTOMATION_*` variables described in the my-bb skill.
- `lib/context-windows.ts`, `components/providers.tsx`: the Providers page (under Agents), a
  context window slider per provider ("All models") and per model. Rules are
  stored in plugin storage and reach the provider CLI through
  `bb.providers.experimental_contributeEnv`, picked by the thread's model:
  Claude Code `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, Codex
  `-c model_context_window=` (via `BB_CODEX_BRIDGE_APP_SERVER_*`), OpenCode
  `OPENCODE_CONFIG_CONTENT` (`limit.context` of that model), Antigravity
  `AGY_CLI_AUTO_COMPACT_OVERRIDE`. Defaults come from Codex's
  `~/.codex/models_cache.json`, `opencode models --verbose`, and known sizes for
  Claude and Antigravity models. A model without a rule gets nothing.
- `lib/after-update.ts`: starts chosen automations when bb comes back with a new
  version (`bb my-bb after-update <id> on`).
- `lib/roles.ts`: shows and edits the roles and teams of the Agent Roles plugin
  through its RPC, and the `@` mention that gives a thread a role.
- `lib/skill-switch.ts`: a switched-off skill is moved to `skills-disabled`.
- `lib/skill-store.ts`: saved versions and the trash, as plain folders in
  `~/.agents/skills-backups`. A version can have a name (such as `3.1`); named
  versions are kept for good, unnamed ones up to 20 per skill. The skill card's
  Versions tab marks the active version and switches to another one in place:
  the folder and the chat command stay, the files change
  (`bb my-bb versions`, `bb my-bb use-version`).
- `lib/skill-github.ts`: installs and updates skills from public GitHub
  repositories; `lib/skill-sources.ts` remembers where each one came from.
  My skills → From GitHub groups them by repository, with a switch per skill and
  per repository, an Update button, and the repository's other skills under
  "Not installed". Check for updates (manual only) downloads only folder
  listings to find updates and new skills.
- `lib/skill-scan.ts`: while the [SkillSpector](../../safety/skill-spector) plugin
  is on, skills are checked before an install or update and in the skill
  dialog's Security tab, and scanner updates show in Installed plugins. Without
  that plugin nothing about checks shows.
- `lib/subagent-models.ts`, `components/subagents.tsx`: Agents → Subagents, the
  list of the [Subagent models](../subagent-models) plugin. Without that plugin
  the page is not in the sidebar.
- `lib/skill-auto.ts`: the skill dialog's "Agents use it on their own" switch.
  Off writes `disable-model-invocation: true` to SKILL.md (Claude Code) and
  `policy.allow_implicit_invocation: false` to agents/openai.yaml (Codex),
  after saving a version; on removes both.
- `lib/tokens.ts`: the estimate of what a skill adds to every thread.
- `lib/interface-changes.ts`: interface changes as switches. The list comes from
  bb's live settings plus CSS styles stored here; switched-off values are kept in
  plugin storage. `ActiveStyles` applies the styles in every bb window.
- `skills/my-bb/`: tells agents to log what they customize.

Develop: `npm install --include=dev`, `bb plugin dev`, `npm run typecheck`.

## Screenshots

![My BB overview hub](./screenshots/my-bb-overview.png)

![My BB interface switches and custom instructions](./screenshots/my-bb-interface.png)
