# Chat

- A **Chat** section in the sidebar: sessions in two modes, Chat and Research.
  Sessions are ordinary threads marked by `originPluginId`; the threads they
  spawn are subsessions, drawn as a tree. Focus Sidebar keeps the whole tree
  out of Focus, Projects, History and auto-archive.
- The session list works like Home's: Chat and Research tabs (`sidebarTabs`;
  opening a session shows its tab, a green dot marks news in the other one),
  sorting, pin and "Mark as done" on each row. Done sessions are archived bb
  threads, kept under **Done** at the end of their tab.
- Unpinned idle sessions become done by themselves after 3 days without
  activity (`autoArchiveEnabled`, `autoArchiveDays`), checked hourly. A session
  counts as active while anything it spawned is.
- Search next to New session opens bb's own thread search (`searchButton`).
- Sessions run in one folder (`bb plugin config my-chat set folder <path>`;
  empty keeps the personal folder). bb only lets a thread run there through a
  project rooted at that folder, which the plugin creates on first use. Rules
  for the agents go in the folder's `AGENTS.md`.
- Opening a session's thread from anywhere lands in the Chat section.
- Coming back to the Chat tab shows what was there, as Home does: the same
  session, or the new-session page if that was open. The place is kept in
  memory only, so after an app reload the Chat tab opens on a new session
  (a reload on a session's own address stays on that session).
- Research sources: the web (on by default for every new session; off tells the agent to stay off the internet — an instruction, not a hard block), plus Telegram, Google Calendar and Google Workspace when bb's MCP gateway has a `telegram`, `gcal` or `google_workspace` connection. Keep those connections off by default: adding a source switches its connection on for the new research session only (gateway `access.setThread`) and tells the agent to change nothing unless asked (an instruction, not a hard block).
- A greeting above the input on new sessions (`bb plugin config my-chat set greeting true`).
- Home's sidebar footer (provider usage, the menu, updates) in Chat too. It is the same footer, not a copy (`bb plugin config my-chat set sidebarFooter true`).

Develop: `npm install --include=dev`, `npx tsc --noEmit`,
`node --test tests/*.test.ts`, `bb plugin build`,
`bb plugin reload my-chat`.

## Screenshots

![Chat dedicated section with its Chat and Research tabs, Done list, and greeting](./screenshots/my-chat-overview.png)
