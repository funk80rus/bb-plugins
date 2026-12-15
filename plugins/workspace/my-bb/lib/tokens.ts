/**
 * About how many tokens a text takes. Each model counts differently; four Latin
 * characters or two others per token is close enough to compare skills.
 */
export function countTokens(text: string): number {
  const other = text.replace(/[\x00-\x7F]/g, "").length;
  return Math.ceil((text.length - other) / 4 + other / 2);
}

/** A skill's line in the list every thread starts with. */
export const countListing = (skill: {
  name: string;
  description: string | null;
}): number => countTokens(`- ${skill.name}: ${skill.description ?? ""}\n`);
