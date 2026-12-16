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
  agent thread (RPC `update_mcp`, in `~/.agents/mcp`) for all outdated servers.
  Setting `mcpUpdatesCard` switches it. The section is plain DOM: a React
  portal's events would make bb's hover card think the pointer left it.
- `components/update-card-hover.tsx`: keeps bb's update card open on the way
  from its footer button (a measured `::after` of the card covers the button
  and the gap). Setting `updateCardHoverZone`.
- `components/mcp-connections.tsx`: the MCP servers connected to bb, read and
  switched through the RPC of bb's own MCP connections plugin.
- `components/automations.tsx`: the same for bb's own Automations plugin.
  `components/automation-settings.tsx` changes an automation's model and
  permission mode (bb's own pickers) and its "every N minutes or hours" interval (`lib/interval.ts`
  turns it into cron). A script automation gets its model through the
  `BB_AUTOMATION_*` variables described in the my-bb skill.
- `lib/after-update.ts`: starts chosen automations when bb comes back with a new
  version (`bb my-bb after-update <id> on`).
- `lib/roles.ts`: shows and edits the roles and teams of the Agent Roles plugin
  through its RPC, and the `@` mention that gives a thread a role.
- `lib/skill-switch.ts`: a switched-off skill is moved to `skills-disabled`.
- `lib/skill-store.ts`: saved versions (last 20 per skill) and the trash, as plain
  folders in `~/.agents/skills-backups`.
- `lib/skill-github.ts`: installs and updates skills from public GitHub
  repositories; `lib/skill-sources.ts` remembers where each one came from.
- `lib/tokens.ts`: the estimate of what a skill adds to every thread.
- `lib/interface-changes.ts`: interface changes as switches. The list comes from
  bb's live settings plus CSS styles stored here; switched-off values are kept in
  plugin storage. `ActiveStyles` applies the styles in every bb window.
- `skills/my-bb/`: tells agents to log what they customize.

Develop: `npm install --include=dev`, `bb plugin dev`, `npm run typecheck`.

## Screenshots

![My BB overview hub](./screenshots/my-bb-overview.png)

![My BB interface switches and custom instructions](./screenshots/my-bb-interface.png)
