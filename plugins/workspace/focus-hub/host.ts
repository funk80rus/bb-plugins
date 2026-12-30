import { uptime } from "node:os";
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { hostContract } from "./host-contract";
import { scanSubprojects, updateSubproject } from "./lib/git-subprojects";

/** Runs on the machine that has the project's folder. */
export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    scan: ({ root, fetch }, context) =>
      scanSubprojects(root, { fetch, signal: context.signal }),
    update: ({ root, path, allowUntracked }, context) =>
      updateSubproject(root, path, { allowUntracked, signal: context.signal }),
    bootedAt: async () => ({ bootedAt: Date.now() - uptime() * 1000 }),
  },
});
