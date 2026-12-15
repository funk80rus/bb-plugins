// Pure rules shared by the page and the export.

interface PluginOrigin {
  offeredBy: { installedBy: "source" | "user" } | null;
}

/** True for plugins the user added, false for those bb installed itself. */
export function isMine(plugin: PluginOrigin): boolean {
  return plugin.offeredBy === null || plugin.offeredBy.installedBy === "user";
}

export interface ChangedPreference {
  key: string;
  value: unknown;
}

/**
 * Layout preferences the user has changed. bb sends no defaults, but a
 * never-touched preference has revision 0; one put back by hand keeps its
 * revision, so the common default values are dropped too.
 */
export function changedPreferences(
  preferences: object,
): ChangedPreference[] {
  return Object.entries(
    preferences as Record<string, { revision: number; value: unknown }>,
  )
    .filter(([key, { revision, value }]) => {
      if (revision === 0 || value === null || value === "__automatic__") {
        return false;
      }
      if (key === "threadContextCard.pinned") return value !== true;
      return !(Array.isArray(value) && value.length === 0);
    })
    .map(([key, { value }]) => ({ key, value }));
}

interface SkillOrigin {
  pluginId: string | null;
  scope: string;
  filePath: string;
}

/** False for skills that plugins and bb itself bring. */
export function isOwnSkill(skill: SkillOrigin): boolean {
  return skill.pluginId === null && skill.scope !== "bb-builtin";
}

/** Own skills in a plain "skills" folder; not the ones Codex manages itself. */
export function canSwitchSkill(skill: SkillOrigin): boolean {
  return (
    isOwnSkill(skill) && /[\\/]skills[\\/][^\\/]+[\\/]SKILL\.md$/.test(skill.filePath)
  );
}
