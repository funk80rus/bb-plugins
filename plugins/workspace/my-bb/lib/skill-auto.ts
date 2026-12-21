// Whether agents may pick a skill on their own or only on the user's call.
// Claude Code reads `disable-model-invocation: true` in SKILL.md; Codex reads
// `policy.allow_implicit_invocation: false` in agents/openai.yaml. Both are
// written together, after a version of the skill is saved.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isMap, parseDocument } from "yaml";
import type { SkillStore } from "./skill-store";
import type { SkillSwitch } from "./skill-switch";

const FRONTMATTER = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---)/;
const FLAG = /^disable-model-invocation:.*(?:\r?\n|$)/m;

/** SKILL.md with the flag set or removed; formatting elsewhere is kept. */
export function withManualFlag(text: string, manual: boolean): string {
  const match = FRONTMATTER.exec(text);
  if (match === null) {
    if (!manual) return text;
    return `---\ndisable-model-invocation: true\n---\n\n${text}`;
  }
  const [whole, open, body, close] = match;
  const eol = open!.endsWith("\r\n") ? "\r\n" : "\n";
  let next = body!.replace(FLAG, "").replace(/\r?\n$/, "");
  if (manual) next = `${next}${eol}disable-model-invocation: true`;
  return text.replace(whole, `${open}${next}${close}`);
}

/** agents/openai.yaml with the policy set, or null to leave the file alone. */
export function withCodexPolicy(text: string | null, manual: boolean): string | null {
  if (text === null) {
    return manual ? "policy:\n  allow_implicit_invocation: false\n" : null;
  }
  const doc = parseDocument(text);
  if (doc.errors.length > 0) throw new Error("agents/openai.yaml is not valid YAML.");
  if (manual) {
    doc.setIn(["policy", "allow_implicit_invocation"], false);
  } else {
    if (!doc.hasIn(["policy", "allow_implicit_invocation"])) return null;
    doc.deleteIn(["policy", "allow_implicit_invocation"]);
    const policy = doc.getIn(["policy"]);
    if (isMap(policy) && policy.items.length === 0) doc.deleteIn(["policy"]);
  }
  return doc.toString();
}

export function createSkillAuto(skills: SkillSwitch, store: SkillStore) {
  return {
    async set(filePath: string, auto: boolean): Promise<void> {
      const { folder } = await skills.find(filePath);
      const skillFile = join(folder, "SKILL.md");
      const codexFile = join(folder, "agents", "openai.yaml");
      const text = await readFile(skillFile, "utf8");
      const codex = await readFile(codexFile, "utf8").catch(() => null);
      const nextText = withManualFlag(text, !auto);
      const nextCodex = withCodexPolicy(codex, !auto);
      if (nextText === text && (nextCodex === null || nextCodex === codex)) return;
      await store.saveVersion(
        filePath,
        auto ? "Before letting agents use it on their own" : "Before making it manual",
      );
      if (nextText !== text) await writeFile(skillFile, nextText);
      if (nextCodex !== null && nextCodex !== codex) {
        await mkdir(join(folder, "agents"), { recursive: true });
        await writeFile(codexFile, nextCodex);
      }
    },
  };
}
