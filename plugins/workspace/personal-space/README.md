# Personal

An experimental **Personal** section for bb (after My BB in the navigation). It starts with two blocks and grows over time.

- **Calendar** — read-only month view of Google Calendar with a day agenda. Calendars can be switched on and off (default: your own calendar and Russian holidays). Trips appear as bands over their dates.
- **Trips** — trip cards with a route picture, a day-by-day timeline (stay, check-out, visits, plans and that day's calendar events), budget and expenses (exact sums in minor units, one currency per trip, PLN by default) and free Markdown sections. The card opens at once and calendar events are added when Google answers. A trip that has started can be marked as having taken place: it leaves the sidebar and stays on the Trips page under its own heading; the same button takes the mark off.
- **Trip mini chat** — one hidden thread per trip. Its agent records what you say with `bb personal trip …`; the command resolves the trip from the calling thread and takes no trip id, so one trip's agent can never change another trip. Picking a model of another agent (**Hand off to new thread** in the model menu) stays in the panel: it moves to a fresh chat of the same trip, and the old chat is archived with your first message. A command from any other thread is refused.

How it reaches the calendar: bb's MCP gateway has no tool-call API for plugins, and a globally-off connection is invisible without a thread. The plugin keeps one hidden service thread (its only message is scheduled for 2099, so no agent turn ever runs), switches `gcal` on for that thread only, and runs `bb mcp-gateway call` as that thread. Only `list_calendars` and `list_events` can be called.

Settings: `projectId`, `providerId`, `model`, `timeZone` (`bb plugin config personal-space set …`). Disable: `bb plugin disable personal-space`.

Develop: `npm install --include=dev`, `npx tsc --noEmit`, `GRACE_LOG_PATH=$PWD/logs/dev.jsonl node scripts/test.mjs`, `bb plugin build`, `bb plugin reload personal-space`.

## Screenshots

![Calendar block with a trip band](./screenshots/personal-calendar.png)

![Trip card with route, timeline and the trip's mini chat](./screenshots/personal-trip.png)

![Trips page: trips ahead and trips that took place](./screenshots/personal-trips.png)

![Offline road map with example stops](./screenshots/road-map.png)

Enable `roadMap` to display an imported offline driving route. The `trip_road_set` RPC accepts a trip ID and a map with total distance in km, an OSRM route, local roads and rivers (encoded polylines, precision 5), and optional access coordinates by stop key in the access object. Use [OpenStreetMap](https://www.openstreetmap.org/copyright) layers. The plugin stores the map locally and falls back to the schematic when stops change. It does not recalculate routes or track traffic.
