import { useState } from "react";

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
  return (
    <span className="row-menu ox-tl__fix">
      <button
        type="button"
        className="ox-link"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={(e) => setMenu(menu === null ? menuDirection(e.currentTarget) : null)}
      >
        Not right?
      </button>
      {menu && (
        <span
          className={
            menu === "up"
              ? "row-menu__panel ox-tl__menu ox-tl__menu--up"
              : "row-menu__panel ox-tl__menu"
          }
          role="menu"
        >
          {choices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              role="menuitem"
              className="row-menu__item"
              onClick={() => {
                onPick(choice.value);
                setMenu(null);
              }}
            >
              Mark as {choice.label.toLowerCase()}
            </button>
          ))}
        </span>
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
      <span className="ox-tl__action">{says}</span>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
        Confirm
      </button>
      <button type="button" className="btn btn-ghost" onClick={onCancel}>
        Cancel
      </button>
    </>
  );
}
