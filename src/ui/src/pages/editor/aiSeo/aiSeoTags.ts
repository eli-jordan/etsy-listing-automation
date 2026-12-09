/** Whether `tag` can be picked or dropped with `currentTags` chosen of at most `maxTags`. */
export function canToggleTag(
  currentTags: readonly string[],
  tag: string,
  maxTags: number,
): boolean {
  return currentTags.includes(tag) || currentTags.length < maxTags;
}
