const MENU_HEIGHT = 140;

/** Up when a timeline entry's menu would run past the bottom of the timeline's scroll area. */
export function menuDirection(button: HTMLElement): "down" | "up" {
  const area = button.closest(".ox-tl-scroll");
  if (area === null) return "down";
  const room = area.getBoundingClientRect().bottom - button.getBoundingClientRect().bottom;
  return room < MENU_HEIGHT ? "up" : "down";
}
