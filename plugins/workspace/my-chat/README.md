# Chat

- A **Chat** section in the sidebar: sessions in two modes, Chat and Research.
  Sessions are ordinary threads marked by `originPluginId`; the threads they
  spawn are subsessions, drawn as a tree. Focus Sidebar keeps the whole tree
  out of Focus, Projects, History and auto-archive.
- Sessions run in one folder (`bb plugin config my-chat set folder <path>`;
  empty keeps the personal folder). bb only lets a thread run there through a
  project rooted at that folder, which the plugin creates on first use. Rules
  for the agents go in the folder's `AGENTS.md`.
- Opening a session's thread from anywhere lands in the Chat section.
- Research sources are a mock so far.
- A greeting above the input on new sessions (`bb plugin config my-chat set greeting true`).

Develop: `npm install --include=dev`, `npx tsc --noEmit`, `bb plugin build`,
`bb plugin reload my-chat`.
