import { useState } from "react";
import { LINK_BASE, READING_ACTION } from "./ui";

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
    <span className="row-menu relative ml-auto">
      <button
        type="button"
        className={`${LINK_BASE} text-[12.5px] font-medium text-ink-60`}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={(e) => setMenu(menu === null ? menuDirection(e.currentTarget) : null)}
      >
        Not right?
      </button>
      {menu && (
        <span
          className={
            // Opened near the bottom of the timeline's scroll area, it opens upward so none is cut off.
            `row-menu__panel right-0 left-auto z-[5] min-w-[220px] ${menu === "up" ? "top-auto bottom-[calc(100%+6px)]" : ""}`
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
