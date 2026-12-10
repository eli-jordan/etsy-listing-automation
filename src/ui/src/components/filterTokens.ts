export type FilterOption = { value: string; label: string; count?: number };

/** One filter: its token (`status`), heading, the chosen value (`"all"` for none) and choices. */
export type FilterGroup = {
  key: string;
  title: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
};

/** A value as a token shows it: `needs_you` reads `needs-you`. */
export const tokenValue = (value: string) => value.replaceAll("_", "-");

/** Whether a typed token's value names `value`, ignoring case. */
export const namesValue = (typed: string, value: string) =>
  tokenValue(value).toLowerCase() === typed.toLowerCase();

/** A finished `key:value ` at the end of the text, with the text before it. */
export function finishedToken(text: string): { rest: string; key: string; value: string } | null {
  const match = /(?:^|\s)([a-z]+):(\S+)\s$/i.exec(text);
  if (match === null) return null;
  return {
    rest: text.slice(0, match.index).trimEnd(),
    key: (match[1] ?? "").toLowerCase(),
    value: tokenValue(match[2] ?? ""),
  };
}

/** One choice per value `labels` names that some item has (or that is `chosen`), with how many
 * items have it, in the order `labels` lists them. */
export function optionsOf<T>(
  items: T[],
  of: (item: T) => string,
  labels: Record<string, string>,
  chosen: string,
): FilterOption[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(of(item), (counts.get(of(item)) ?? 0) + 1);
  return Object.keys(labels)
    .filter((value) => counts.has(value) || value === chosen)
    .map((value) => ({ value, label: labels[value] ?? value, count: counts.get(value) ?? 0 }));
}
