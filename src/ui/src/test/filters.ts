import { fireEvent, screen, within } from "@testing-library/react";

/** A list's filter choices for one group, opening them from the search's filter button, or the
 * phone's one button for both. */
export function filterChoices(group: string) {
  if (screen.queryByRole("radiogroup", { name: group }) === null)
    fireEvent.click(screen.getByRole("button", { name: /^(Filters|Search and filter)/ }));
  return within(screen.getByRole("radiogroup", { name: group }));
}

/** Each choice's label and count, as the group lists them ("Any5", "Draft2"). */
export function choiceTexts(group: string): string[] {
  return filterChoices(group)
    .getAllByRole("radio")
    .map((choice) => choice.textContent ?? "");
}

/** Picks the choice whose label starts with `option` in a group of the search's filters. */
export function pickFilter(group: string, option: string) {
  const escaped = option.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  fireEvent.click(filterChoices(group).getByRole("radio", { name: new RegExp(`^${escaped}`) }));
}

/** Removes the search field's `token` chip (`status:draft`) with its x. */
export function removeFilter(token: string) {
  fireEvent.click(screen.getByRole("button", { name: `Remove ${token}` }));
}
