/** `"349–402 NOK"` from prices written as `Money` prints itself (`"349 NOK"`); one amount when
 * they are all the same, `null` with none. */
export function priceRange(prices: readonly string[]): string | null {
  const split = prices.map((price) => price.split(" "));
  const amounts = split.map(([amount]) => Number(amount)).filter((n) => !Number.isNaN(n));
  if (amounts.length === 0) return null;
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  const span = low === high ? String(low) : `${low}–${high}`;
  return `${span} ${split[0]?.[1] ?? ""}`.trim();
}

/** A pricing plan's file name read as words: `medium-profit-comfort-colors-1717` for the
 * `comfort-colors-1717` garment is "Medium profit". */
export function planLabel(name: string, garmentProfile: string): string {
  const suffix = `-${garmentProfile}`;
  const own = garmentProfile !== "" && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
  const words = own.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
