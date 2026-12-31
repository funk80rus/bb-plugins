# Focus Hub (`bb-plugin-focus-hub`)

Three-tab BB sidebar (`Focus`, `Projects`, `History`) built for high-signal thread management:

- **Focus tab**: shows active threads (capped to 10 unpinned by default, pinned always stay visible), quick-complete (`✓`) button, and automatic archiving of idle unpinned threads after a configurable number of days.
- **Projects tab**: group projects, upload custom project icons, hide or remove projects from the list without touching files or threads on disk, and view completed sessions alongside active ones.
- **Start and stop (`▶` / `■`)**: give a project or a subproject its own start command once, then run it in the background with one click. A green dot means it runs; a red dot means it stopped by itself, and opens its output. The command runs in a bb terminal, and `■` ends it with everything it started. For commands that return at once (`docker compose up -d`), add a stop command.
- **Subprojects**: list the Git repositories inside a project, check them for new commits on request, and update them. Only a checkout without your edits or commits is moved forward; otherwise nothing is touched and you can hand the update to an agent. Nested submodules move together with their parent. A repository with a `package.json` start script or a Python `main.py` can be run from its row with `▶`; its command is detected, and can be edited in its run settings.
- **History tab**: browse archived/completed sessions with instant restore (`↺`) back to Focus.
- **Search button**: bb's thread search as an icon to the right of New thread.
- **Footer usage bar**: compact inline provider usage percentages right inside the sidebar footer.

## Develop

```sh
npm install
npx tsc --noEmit
npm test
bb plugin build
bb plugin reload focus-hub
```

## Screenshots

![Focus Hub sidebar with Focus, Projects, History tabs and the search button](./screenshots/focus-hub-sidebar.png)

![Subprojects of a project with new commits, run buttons, and a failed run marked by a red dot](./screenshots/focus-hub-subprojects.jpg)

![Output of a project that stopped by itself](./screenshots/focus-hub-run-output.jpg)
