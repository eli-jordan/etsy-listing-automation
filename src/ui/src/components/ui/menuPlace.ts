/** The box a ⋯ menu opens from: its button's rect, or a held finger's point. */
export type MenuAnchor = { top: number; bottom: number; left: number; right: number };

const MENU_GAP = 6;
const MENU_EDGE = 8;

/** Where a menu opened from `anchor` sits: just under it with right edges lined up, above it
 * when it would run off the bottom, and never past a screen edge. `top` and `right` are the
 * menu's margins from the screen's top and right. */
export function menuPlace(
  anchor: MenuAnchor,
  menu: { width: number; height: number },
  screen: { width: number; height: number },
): { top: number; right: number; above: boolean } {
  const right = Math.min(
    Math.max(screen.width - anchor.right, MENU_EDGE),
    screen.width - menu.width - MENU_EDGE,
  );
  const below = anchor.bottom + MENU_GAP;
  const above = below + menu.height > screen.height - MENU_EDGE;
  const top = above ? Math.max(MENU_EDGE, anchor.top - MENU_GAP - menu.height) : below;
  return { top, right, above };
}
