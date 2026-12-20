/** Etsy's limits on a listing's tags, as `core/config/listing.py` checks them on save. */
export const MAX_TAGS = 13;
export const MAX_TAG_LENGTH = 20;

export function canToggleTag(currentTags: readonly string[], tag: string): boolean {
  return currentTags.includes(tag) || currentTags.length < MAX_TAGS;
}

/** Why `tag` can't join `currentTags`, or null when it can. */
export function tagRefusal(currentTags: readonly string[], tag: string): string | null {
  if (tag.length > MAX_TAG_LENGTH) return `Etsy allows ${MAX_TAG_LENGTH} characters in a tag`;
  if (currentTags.length >= MAX_TAGS) return `Etsy allows ${MAX_TAGS} tags`;
  return null;
}
