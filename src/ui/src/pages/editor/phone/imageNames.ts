import { isCanvas, mediaLabel, refName } from "../../../media";
import type { MediaEntry } from "../../../types";

/**
 * The gallery's images as a phone names them (seller review, *readable image row names*): the
 * template or file name as words, its colour after a dot, and without the product code (a word
 * with a digit, such as `cc1717`) that starts two or more of the gallery's names.
 */
export function imageNames(media: readonly MediaEntry[]): string[] {
  const slugs = media.map(slugOf);
  const counts = new Map<string, number>();
  for (const slug of slugs) {
    const code = slug === null ? null : codeOf(slug);
    if (code !== null) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return media.map((entry, index) => {
    const slug = slugs[index];
    if (slug === null || slug === undefined) return mediaLabel(entry);
    const code = codeOf(slug);
    const rest = code === null ? "" : slug.slice(code.length + 1);
    const shared = code !== null && rest !== "" && (counts.get(code) ?? 0) > 1;
    const name = words(shared ? rest : slug);
    const colour = typeof entry === "object" && "colour" in entry ? entry.colour : null;
    return colour ? `${name} · ${words(colour)}` : name;
  });
}

/** `"chalky-mint"` as `"Chalky Mint"`. */
export function words(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** The name a code would come off: a template's or a file's; none for a canvas. */
function slugOf(entry: MediaEntry): string | null {
  if (typeof entry === "string") return refName(entry);
  return isCanvas(entry) ? null : entry.template;
}

/** The name's first word when it is a product code. */
function codeOf(slug: string): string | null {
  const first = slug.split("-")[0] ?? "";
  return /\d/.test(first) ? first : null;
}
