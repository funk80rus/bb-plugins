# Crossroads

A bb plugin for following the people who make bb plugins: every plugin they
make (in the store or in progress), and a
feed of what is new. See PLUGIN_OVERVIEW.md for the user-facing description
and skills/crossroads/SKILL.md for the agent commands.

## How it finds plugins

- `https://getbb.app/marketplace/v2/marketplace.json` — listed plugins with
  their GitHub author.
- `https://getbb.app/marketplace/index/v1/report.json` — the crawler's verdict
  and version for every source it saw, including unlisted ones.
- GitHub API — each person's repositories with the `bb-plugin` topic; with a
  token, private repositories shared with you too.

Responses are cached with ETags in the plugin database; a check runs every
30 minutes and on demand.

## Develop

```sh
npm install
npx tsc --noEmit
bb plugin build && bb plugin install . --yes
```

## Screenshots

![Crossroads plugin author discovery and release tracking](./screenshots/crossroads-feed.png)
