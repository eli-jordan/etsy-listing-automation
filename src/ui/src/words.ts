/** A slug as a name: `"chalky-mint"` as `"Chalky Mint"`, `"paw_prints"` as `"Paw Prints"`. */
export function words(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
