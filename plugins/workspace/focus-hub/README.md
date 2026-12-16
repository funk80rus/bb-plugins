# Focus Hub (`bb-plugin-focus-hub`)

Three-tab BB sidebar (`Focus`, `Projects`, `History`) built for high-signal thread management:

- **Focus tab**: shows active threads (capped to 10 unpinned by default, pinned always stay visible), quick-complete (`✓`) button, and automatic archiving of idle unpinned threads after a configurable number of days.
- **Projects tab**: group projects, upload custom project icons, hide or remove projects from the list without touching files or threads on disk, and view completed sessions alongside active ones.
- **History tab**: browse archived/completed sessions with instant restore (`↺`) back to Focus.
- **Footer usage bar**: compact inline provider usage percentages right inside the sidebar footer.

## Develop

```sh
npm install
npx tsc --noEmit
bb plugin build
bb plugin reload focus-hub
```

## Screenshots

![Focus Hub sidebar with Focus, Projects, History tabs and inline usage bar](./screenshots/focus-hub-sidebar.png)
