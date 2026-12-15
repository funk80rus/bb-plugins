Understand risky shell commands before approving them, without parsing dense flag chains by hand.

## What you get

- **Inline explanation card**: automatically appears inside BB's command approval popup whenever an agent requests permission to run a shell command.
- **Risk level and intent**: classifies commands by impact (read-only, file edits, git/network mutations, destructive actions), summarizes what the command does, and highlights key risks in Russian.
- **Optional AI context enrichment**: combines local rule-based parsing with an optional AI pass using recent conversation context to explain why the agent wants to run the command right now.
- **Secret redaction**: strips obvious tokens, API keys, and passwords before sending command snippets to an AI helper.

## Configuration

Control behavior from plugin settings or My BB → Interface → Plugins:

- `enabled` — toggle approval explanation cards on or off.
- `aiEnrichment` — enable or disable AI-assisted intent summaries.
- `aiProvider` — choose `auto` or a specific configured provider for enrichment.
