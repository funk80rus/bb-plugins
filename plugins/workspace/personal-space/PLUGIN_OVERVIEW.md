An experimental **Personal** section for bb: your calendar and your trips next to your agents.

## What you get

- **Personal section** in the navigation rail, with its own sidebar. Blocks are tabs; new blocks are added over time.
- **Calendar**: a read-only month view of your Google Calendar through bb's MCP gateway (`gcal` connection). Pick which calendars to show; trips are drawn as bands over their dates. The connection stays switched off globally — the plugin turns it on only for its own hidden service thread.
- **Trips**: one card per trip with a playful route picture, a day-by-day timeline (where you sleep, what is planned, calendar events of that day), budget and expenses, and free Markdown sections that differ from trip to trip.
- **Mini chat per trip**: tell the trip's agent in free form what is planned, what happened and what was spent. It records everything with `bb personal trip` commands, which only ever change the trip of that chat. Trip chats are hidden threads: they never show up in Home or Chat.

## Configuration

`bb plugin config personal-space set <key> <value>` or My BB → Interface → Plugins:

- `projectId` — project for trip chats and the calendar service thread (default `proj_personal`).
- `providerId`, `model` — default agent for new trip chats (default `acp-opencode`, `opencode-go/deepseek-v4.1-flash`); switch the model in any chat. A model of another agent moves the panel to a fresh chat of the same trip and archives the old one.
- `timeZone` — time zone of the calendar view (default `Europe/Warsaw`).

Turn the whole section off with `bb plugin disable personal-space`.
