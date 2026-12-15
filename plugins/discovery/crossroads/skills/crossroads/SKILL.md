---
name: crossroads
description: Follow the people who make bb plugins, list their plugins (in the store or still in progress), read the feed of new plugins and releases, star plugins, and say how to install one. Use when the user asks what a plugin author they follow made, what is new from them, or wants to follow or unfollow someone.
---

# Crossroads

Crossroads (sidebar page **Crossroads**) keeps the user's personal list of
people they follow, by GitHub login. Following is one-way and private: the
person is not asked or told. Every bb plugin a followed person makes is
found from:

- the bb store catalog (listed plugins, with their GitHub author);
- the store crawler's report (repositories with the `bb-plugin` topic that
  are not listed yet, such as ones without a `vX.Y.Z` release tag);
- GitHub itself (new repositories with the `bb-plugin` topic, and private
  ones shared with the user when a GitHub token is set in the plugin's
  settings).

Plugins stay in their authors' repositories. Crossroads never copies or
publishes code.

## Commands

```
bb crossroads people [--json]                  # who the user follows, plugin counts
bb crossroads add <login|link...>              # follow
bb crossroads remove <login>                   # unfollow
bb crossroads plugins [login] [--json]         # everyone followed, or one person
bb crossroads show <plugin> [--json]           # status, source, overview, install command
bb crossroads feed [--limit N] [--json]
bb crossroads star|unstar <plugin>
bb crossroads starred [--json]
bb crossroads refresh                          # re-read the catalog and GitHub now
```

`<plugin>` is a plugin id, its name, or `owner/repo[/subdir]`.

## Installing

Do not install plugins on your own: a plugin runs with full access to bb.
Show the user the plugin and the command from `bb crossroads show`, or tell
them to press Install on its card, which shows the exact source and commit
before it installs. A plugin marked "no release yet" or "GitHub only" is not
in the store; installing it takes the repository's default branch.

## Sharing the list

The copy button next to **Following** in the sidebar copies
`bb crossroads add <logins…>`. Whoever runs it follows the same people.
