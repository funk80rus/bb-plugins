import { randomUUID } from "node:crypto";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { archiveInactiveThreads } from "./lib/auto-archive";
import { createProjectTools, projectToolsContract } from "./lib/project-tools";

export const tabSchema = z.enum(["focus", "projects", "history"]);
export type SidebarTab = z.infer<typeof tabSchema>;

export const focusSortSchema = z.enum(["activity", "created", "title"]);
export type FocusSort = z.infer<typeof focusSortSchema>;

export const projectsSortSchema = z.enum(["activity", "name"]);
export type ProjectsSort = z.infer<typeof projectsSortSchema>;

export const projectGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  collapsed: z.boolean(),
});
export type ProjectGroup = z.infer<typeof projectGroupSchema>;

export const projectIconDataUrlSchema = z
  .string()
  .max(131_072)
  .refine(
    (value) =>
      /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(
        value,
      ),
    "Expected a base64 image data URL",
  );

export const sidebarStateSchema = z.object({
  groups: z.array(projectGroupSchema),
  projectGroupMap: z.record(z.string(), z.string()),
  projectIcons: z.record(z.string(), z.string()),
  hiddenProjectIds: z.array(z.string()),
  removedProjectIds: z.array(z.string()),
  expandedProjectIds: z.array(z.string()),
  hiddenSectionExpanded: z.boolean(),
  activeTab: tabSchema,
  focusSort: focusSortSchema,
  projectsSort: projectsSortSchema,
  personalGroupCollapsed: z.boolean(),
});
export type SidebarState = z.infer<typeof sidebarStateSchema>;

const DEFAULT_STATE: SidebarState = {
  groups: [],
  projectGroupMap: {},
  projectIcons: {},
  hiddenProjectIds: [],
  removedProjectIds: [],
  expandedProjectIds: [],
  hiddenSectionExpanded: false,
  activeTab: "focus",
  focusSort: "activity",
  projectsSort: "activity",
  personalGroupCollapsed: false,
};

const usageCostSchema = z.object({
  usedUsdCents: z.number(),
  limitUsdCents: z.number(),
});

const usageWindowSchema = z.object({
  label: z.string(),
  usedPercent: z.number(),
  resetsAt: z.string().nullable(),
  cost: usageCostSchema.nullable(),
});
export type UsageWindow = z.infer<typeof usageWindowSchema>;

const usagePayloadSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    accountEmail: z.string().nullable(),
    planLabel: z.string().nullable(),
    windows: z.array(usageWindowSchema),
  }),
  z.object({ status: z.literal("not_installed") }),
  z.object({ status: z.literal("unauthenticated") }),
  z.object({ status: z.literal("expired") }),
  z.object({ status: z.literal("error"), message: z.string() }),
]);

const iconTintSchema = z.object({
  light: z.string(),
  dark: z.string(),
});

const usageProviderSchema = z.object({
  id: z.string(),
  providerId: z.string(),
  accountLabel: z.string().nullable(),
  displayName: z.string(),
  logoUrl: z.string().nullable(),
  icon: z.object({ glyph: z.string() }).nullable(),
  strings: z.object({ iconTint: iconTintSchema.nullable() }),
  usage: usagePayloadSchema.nullable(),
});
export type UsageProvider = z.infer<typeof usageProviderSchema>;

const usageMachineSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  status: z.enum(["connected", "disconnected"]),
  providers: z.array(usageProviderSchema),
  error: z.string().nullable(),
});

const providerUsageResponseSchema = z.object({
  machines: z.array(usageMachineSchema),
  error: z.string().nullable(),
});
export type ProviderUsageResponse = z.infer<typeof providerUsageResponseSchema>;

const bbProviderUsageRawSchema = z.object({
  machines: z.array(usageMachineSchema),
});

export const rpcContract = defineRpcContract({
  ...projectToolsContract,
  get_state: {
    input: z.null(),
    output: sidebarStateSchema,
  },
  update_state: {
    input: z.object({
      activeTab: tabSchema.optional(),
      focusSort: focusSortSchema.optional(),
      projectsSort: projectsSortSchema.optional(),
      expandedProjectIds: z.array(z.string()).optional(),
      hiddenProjectIds: z.array(z.string()).optional(),
      removedProjectIds: z.array(z.string()).optional(),
      hiddenSectionExpanded: z.boolean().optional(),
      personalGroupCollapsed: z.boolean().optional(),
    }),
    output: sidebarStateSchema,
  },
  create_group: {
    input: z.object({
      name: z.string().trim().min(1).max(80),
    }),
    output: sidebarStateSchema,
  },
  rename_group: {
    input: z.object({
      id: z.string().min(1),
      name: z.string().trim().min(1).max(80),
    }),
    output: sidebarStateSchema,
  },
  delete_group: {
    input: z.object({
      id: z.string().min(1),
    }),
    output: sidebarStateSchema,
  },
  toggle_group_collapsed: {
    input: z.object({
      id: z.string().min(1),
      collapsed: z.boolean(),
    }),
    output: sidebarStateSchema,
  },
  assign_project_group: {
    input: z.object({
      projectId: z.string().min(1),
      groupId: z.string().min(1).nullable(),
    }),
    output: sidebarStateSchema,
  },
  toggle_project_hidden: {
    input: z.object({
      projectId: z.string().min(1),
      hidden: z.boolean(),
    }),
    output: sidebarStateSchema,
  },
  remove_project_from_list: {
    input: z.object({
      projectId: z.string().min(1),
    }),
    output: sidebarStateSchema,
  },
  restore_project_to_list: {
    input: z.object({
      projectId: z.string().min(1),
    }),
    output: sidebarStateSchema,
  },
  set_project_icon: {
    input: z.object({
      projectId: z.string().min(1),
      dataUrl: projectIconDataUrlSchema.nullable(),
    }),
    output: sidebarStateSchema,
  },
  get_provider_usage: {
    input: z.object({
      force: z.boolean().default(false),
    }),
    output: providerUsageResponseSchema,
  },
  update_check_threads: {
    input: z.null(),
    output: z.object({ threadIds: z.array(z.string()) }),
  },
  run_auto_archive: {
    input: z.null(),
    output: z.object({
      archivedIds: z.array(z.string()),
      checkedCount: z.number(),
      inactiveDays: z.number(),
      enabled: z.boolean(),
    }),
  },
});

const STATE_KEY = "sidebar_state";
const STATE_CHANGED = "state-changed";
const USAGE_CHANGED = "usage-changed";

export default function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    inlineUsageBar: {
      type: "boolean",
      label: "Inline provider usage in footer",
      description:
        "Show all connected provider usage percentages inline in the sidebar footer.",
      default: false,
    },
    usageDisplayMode: {
      type: "select",
      label: "Footer usage metric",
      description:
        "Choose whether each provider shows its highest quota window (max) or its primary 5h/first window (primary).",
      options: ["max", "primary"],
      default: "max",
    },
    searchButton: {
      type: "boolean",
      label: "Search button next to New thread",
      description:
        "Show bb's thread search as an icon to the right of New thread, above the list.",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    focusLimit: {
      type: "boolean",
      label: "Show at most 10 unpinned threads in Focus",
      description:
        "Focus lists the 10 unpinned threads with the latest activity. Pinned threads don't count; older threads stay in History.",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    customProjectIcons: {
      type: "boolean",
      label: "Custom project icons",
      description:
        "Show custom icons instead of the default folder icon for projects.",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    allowRemoveProjects: {
      type: "boolean",
      label: "Remove projects from Projects list",
      description:
        "Allow removing projects from the Projects list without touching folders on disk or deleting BB threads.",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    quickCompleteButton: {
      type: "boolean",
      label: "Mark sessions as done (✓) & keep in Projects",
      description:
        "Show a checkmark button on sessions to mark them completed (removes from Focus, keeps them in Projects and History).",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    projectRunner: {
      type: "boolean",
      label: "Start and stop button on projects",
      description:
        "Show ▶ on projects in the Projects tab. It runs the project's own start command in the background until you press ■.",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    subprojects: {
      type: "boolean",
      label: "Subprojects in the project menu",
      description:
        "List the Git repositories inside a project, check them for new commits and update the ones you haven't changed.",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    subprojectRunner: {
      type: "boolean",
      label: "Start and stop button on subprojects",
      description:
        "Show ▶ on runnable Git repositories in a project's subprojects list. It runs the repository's own start command in the background until you press ■.",
      // Off until set, so that My BB lists it as a switch once it is on.
      default: false,
    },
    autoArchiveEnabled: {
      type: "boolean",
      label: "Auto-archive inactive Focus threads",
      description:
        "Automatically archive unpinned idle threads after they have had no activity for the configured number of days.",
      default: false,
    },
    autoArchiveDays: {
      type: "number",
      label: "Auto-archive inactivity (days)",
      description:
        "Number of days without activity before an unpinned idle thread is moved to History (archived).",
      experimental_schema: z.number().int().min(1).max(365),
      default: 3,
    },
  });

  let writeQueue: Promise<unknown> = Promise.resolve();
  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const result = writeQueue.then(work, work);
    writeQueue = result.catch(() => undefined);
    return result;
  }

  async function readState(): Promise<SidebarState> {
    const raw = await bb.storage.kv.get<unknown>(STATE_KEY);
    const parsed = sidebarStateSchema.safeParse({
      ...DEFAULT_STATE,
      ...(typeof raw === "object" && raw !== null ? raw : {}),
    });
    return parsed.success ? parsed.data : { ...DEFAULT_STATE };
  }

  async function mutateState(
    updater: (current: SidebarState) => SidebarState,
  ): Promise<SidebarState> {
    return serialize(async () => {
      const current = await readState();
      const next = updater(current);
      await bb.storage.kv.set(STATE_KEY, next);
      bb.realtime.publish(STATE_CHANGED, null);
      return next;
    });
  }

  async function readProviderUsage(force: boolean): Promise<ProviderUsageResponse> {
    try {
      const providers = await bb.sdk.providers.list().catch(() => []);
      const providerIds = providers.map((p) => p.id);
      const raw = await bb.sdk.plugins.callRpc({
        pluginId: "bb--provider-usage",
        method: "getUsage",
        input: {
          force,
          machineIds: null,
          providerIds,
          maxAgeMs: force ? 0 : 120_000,
        },
        outputSchema: bbProviderUsageRawSchema,
      });
      return { machines: raw.machines, error: null };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      bb.log.warn(`Could not read provider usage: ${message}`);
      return { machines: [], error: message };
    }
  }

  /**
   * Threads made by the automations My BB runs after a bb update. A script
   * automation spawns its thread itself, so the id is read from the run's
   * output ("… в треде thr_…"); an agent automation records it on the run.
   */
  async function readUpdateCheckThreads(): Promise<string[]> {
    try {
      const { automationIds } = await bb.sdk.plugins.callRpc({
        pluginId: "my-bb",
        method: "after_update",
        input: null,
        outputSchema: z.object({ automationIds: z.array(z.string()) }),
      });
      if (automationIds.length === 0) return [];
      const { automations } = await bb.sdk.plugins.callRpc({
        pluginId: "automations",
        method: "automations_overview",
        input: null,
        outputSchema: z.object({
          automations: z.array(
            z.object({
              automation: z.object({ id: z.string(), projectId: z.string() }),
            }),
          ),
        }),
      });
      const ids = new Set<string>();
      for (const { automation } of automations) {
        if (!automationIds.includes(automation.id)) continue;
        const { runs } = await bb.sdk.plugins.callRpc({
          pluginId: "automations",
          method: "automations_runs",
          input: { projectId: automation.projectId, automationId: automation.id },
          outputSchema: z.object({
            runs: z.array(
              z.object({
                threadId: z.string().nullable().optional(),
                output: z.string().nullable().optional(),
              }),
            ),
          }),
        });
        for (const run of runs) {
          if (run.threadId) ids.add(run.threadId);
          for (const match of run.output?.match(/\bthr_[a-z0-9]+\b/g) ?? []) {
            ids.add(match);
          }
        }
      }
      return [...ids];
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      bb.log.warn(`Could not read update-check threads: ${message}`);
      return [];
    }
  }

  const projectTools = createProjectTools(bb);

  bb.rpc.register(rpcContract, {
    ...projectTools.handlers,
    get_state: () => readState(),
    update_state: (patch) =>
      mutateState((state) => ({
        ...state,
        ...(patch.activeTab !== undefined ? { activeTab: patch.activeTab } : {}),
        ...(patch.focusSort !== undefined ? { focusSort: patch.focusSort } : {}),
        ...(patch.projectsSort !== undefined
          ? { projectsSort: patch.projectsSort }
          : {}),
        ...(patch.expandedProjectIds !== undefined
          ? { expandedProjectIds: [...new Set(patch.expandedProjectIds)] }
          : {}),
        ...(patch.hiddenProjectIds !== undefined
          ? { hiddenProjectIds: [...new Set(patch.hiddenProjectIds)] }
          : {}),
        ...(patch.removedProjectIds !== undefined
          ? { removedProjectIds: [...new Set(patch.removedProjectIds)] }
          : {}),
        ...(patch.hiddenSectionExpanded !== undefined
          ? { hiddenSectionExpanded: patch.hiddenSectionExpanded }
          : {}),
        ...(patch.personalGroupCollapsed !== undefined
          ? { personalGroupCollapsed: patch.personalGroupCollapsed }
          : {}),
      })),
    create_group: ({ name }) =>
      mutateState((state) => {
        const id = `grp_${randomUUID().slice(0, 8)}`;
        return {
          ...state,
          groups: [...state.groups, { id, name, collapsed: false }],
        };
      }),
    rename_group: ({ id, name }) =>
      mutateState((state) => ({
        ...state,
        groups: state.groups.map((group) =>
          group.id === id ? { ...group, name } : group,
        ),
      })),
    delete_group: ({ id }) =>
      mutateState((state) => {
        const nextMap: Record<string, string> = {};
        for (const [projectId, groupId] of Object.entries(state.projectGroupMap)) {
          if (groupId !== id) nextMap[projectId] = groupId;
        }
        return {
          ...state,
          groups: state.groups.filter((group) => group.id !== id),
          projectGroupMap: nextMap,
        };
      }),
    toggle_group_collapsed: ({ id, collapsed }) =>
      mutateState((state) => ({
        ...state,
        groups: state.groups.map((group) =>
          group.id === id ? { ...group, collapsed } : group,
        ),
      })),
    assign_project_group: ({ projectId, groupId }) =>
      mutateState((state) => {
        const nextMap = { ...state.projectGroupMap };
        if (groupId === null) {
          delete nextMap[projectId];
        } else if (state.groups.some((group) => group.id === groupId)) {
          nextMap[projectId] = groupId;
        }
        return { ...state, projectGroupMap: nextMap };
      }),
    toggle_project_hidden: ({ projectId, hidden }) =>
      mutateState((state) => {
        const set = new Set(state.hiddenProjectIds);
        if (hidden) set.add(projectId);
        else set.delete(projectId);
        return { ...state, hiddenProjectIds: [...set] };
      }),
    remove_project_from_list: ({ projectId }) =>
      mutateState((state) => {
        const removed = new Set(state.removedProjectIds);
        removed.add(projectId);
        const nextMap = { ...state.projectGroupMap };
        delete nextMap[projectId];
        return {
          ...state,
          removedProjectIds: [...removed],
          hiddenProjectIds: state.hiddenProjectIds.filter((id) => id !== projectId),
          expandedProjectIds: state.expandedProjectIds.filter((id) => id !== projectId),
          projectGroupMap: nextMap,
        };
      }),
    restore_project_to_list: ({ projectId }) =>
      mutateState((state) => ({
        ...state,
        removedProjectIds: state.removedProjectIds.filter((id) => id !== projectId),
      })),
    set_project_icon: ({ projectId, dataUrl }) =>
      mutateState((state) => {
        const nextIcons = { ...state.projectIcons };
        if (dataUrl === null) {
          delete nextIcons[projectId];
        } else {
          nextIcons[projectId] = dataUrl;
        }
        return { ...state, projectIcons: nextIcons };
      }),
    get_provider_usage: ({ force }) => readProviderUsage(force),
    update_check_threads: async () => ({
      threadIds: await readUpdateCheckThreads(),
    }),
    run_auto_archive: async () => {
      const cfg = await settings.get();
      const days =
        typeof cfg.autoArchiveDays === "number" && cfg.autoArchiveDays >= 1
          ? Math.floor(cfg.autoArchiveDays)
          : 3;
      const enabled = cfg.autoArchiveEnabled === true;
      const result = await archiveInactiveThreads(bb, days);
      return { ...result, enabled };
    },
  });

  // Hourly auto-archive sweep (with catch-up if bb was closed or Mac slept).
  let archiveInFlight: Promise<unknown> | null = null;
  const runScheduledAutoArchive = async () => {
    if (archiveInFlight) return archiveInFlight;
    const work = (async () => {
      const cfg = await settings.get();
      if (cfg.autoArchiveEnabled !== true) return;
      const days =
        typeof cfg.autoArchiveDays === "number" && cfg.autoArchiveDays >= 1
          ? Math.floor(cfg.autoArchiveDays)
          : 3;
      await archiveInactiveThreads(bb, days);
    })();
    archiveInFlight = work.finally(() => {
      archiveInFlight = null;
    });
    return archiveInFlight;
  };

  bb.background.schedule("auto-archive-focus", "15 * * * *", async () => {
    await runScheduledAutoArchive();
  });

  // Also check shortly after load so enabling auto-archive cleans up right away.
  const startupArchiveTimer = setTimeout(() => {
    void runScheduledAutoArchive().catch((cause) => {
      const message = cause instanceof Error ? cause.message : String(cause);
      bb.log.warn(`Startup auto-archive check failed: ${message}`);
    });
  }, 10_000);

  // Notify connected footers shortly after a turn finishes so usage stays fresh.
  let usageTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleUsageRefresh = () => {
    if (usageTimer !== null) clearTimeout(usageTimer);
    usageTimer = setTimeout(() => {
      usageTimer = null;
      bb.realtime.publish(USAGE_CHANGED, null);
    }, 2_000);
  };
  bb.events.on("thread.idle", scheduleUsageRefresh);
  bb.events.on("thread.failed", scheduleUsageRefresh);

  return () => {
    projectTools.dispose();
    clearTimeout(startupArchiveTimer);
    if (usageTimer !== null) clearTimeout(usageTimer);
  };
}
