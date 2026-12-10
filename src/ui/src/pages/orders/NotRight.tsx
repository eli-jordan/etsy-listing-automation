import { useCallback, useRef, useState } from "react";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { READING_ACTION } from "./ui";

const MENU_HEIGHT = 140;

/** Up when the menu would run past the bottom of the timeline's scroll area. */
function menuDirection(button: HTMLElement): "down" | "up" {
  const area = button.closest(".ox-tl-scroll");
  if (area === null) return "down";
  const room = area.getBoundingClientRect().bottom - button.getBoundingClientRect().bottom;
  return room < MENU_HEIGHT ? "up" : "down";
}

/** A timeline entry's quiet **Not right?**: a menu of what it really was. */
export function NotRightMenu<T extends string>({
  choices,
  onPick,
}: {
  choices: { value: T; label: string }[];
  onPick: (value: T) => void;
}) {
  const [menu, setMenu] = useState<"down" | "up" | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => setMenu(null), []);
  useMenuDismiss(menu !== null, rootRef, close);
  return (
    <span className="relative ml-auto inline-block" ref={rootRef}>
      <button
        type="button"
        className="btn-link text-sm font-medium text-ink-soft"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={(e) => setMenu(menu === null ? menuDirection(e.currentTarget) : null)}
      >
        Not right?
      </button>
      {menu && (
        <Menu
          className={
            // Opened near the bottom of the timeline's scroll area, it opens upward so none is cut off.
            `absolute right-0 z-[5] min-w-[220px] ${menu === "up" ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"}`
          }
        >
          {choices.map((choice) => (
            <MenuItem
              key={choice.value}
              onClick={() => {
                onPick(choice.value);
                setMenu(null);
              }}
            >
              Mark as {choice.label.toLowerCase()}
            </MenuItem>
          ))}
        </Menu>
      )}
    </span>
  );
}

/** What the picked correction will do, with **Confirm** and **Cancel**. */
export function ConfirmCorrection({
  says,
  busy,
  onConfirm,
  onCancel,
}: {
  says: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <>
      <span className={READING_ACTION}>{says}</span>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
        Confirm
      </button>
      <button type="button" className="btn btn-ghost" onClick={onCancel}>
        Cancel
      </button>
    </>
  );
}
