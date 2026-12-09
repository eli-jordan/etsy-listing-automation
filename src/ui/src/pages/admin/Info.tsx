import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type CSSProperties, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useIsPhone } from "../../phone/usePhone";
import { INFO } from "./shopFields";

// s-info-btn and s-info: AdminPage closes an open card on a click outside both.
// On a phone the (i) gets a 44px hit area.
const INFO_BUTTON =
  "inline-flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-pill p-0 align-middle [border:none] hover:text-accent-600 hover:[background:var(--color-accent-100)] focus-visible:[outline:2px_solid_var(--color-accent)] phone:relative phone:after:absolute phone:after:inset-[-11px]";
// On a phone: under its button across the content width (usePhoneCardPlacement), each part on a
// line of its own, clear of its close button.
const POPOVER =
  "absolute z-5 w-[300px] rounded-md border border-divider bg-bg px-4 py-3 text-left text-[13px] leading-[1.5] font-normal whitespace-normal text-text [box-shadow:0_10px_28px_rgb(40_30_20/0.18)] before:absolute before:top-[-6px] before:left-[18px] before:h-[10px] before:w-[10px] before:border-t before:border-l before:border-t-divider before:border-l-divider before:bg-bg before:[transform:rotate(45deg)] phone:top-[calc(100%+10px)] phone:z-25 phone:max-w-none phone:pr-[48px] phone:before:left-[var(--s-info-arrow,18px)] phone:[&>span]:block";

export interface InfoState {
  open: string | null;
  toggle: (field: string) => void;
}

/** Where a phone's card sits: under its button, across the page's content
 * width, its arrow on the button. Measured: the button can sit anywhere in its row. */
function usePhoneCardPlacement(
  anchor: RefObject<HTMLSpanElement | null>,
  active: boolean,
): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>();
  useLayoutEffect(() => {
    if (!active) return;
    const place = () => {
      const own = anchor.current;
      const page = own?.closest(".adm-page");
      if (!own || !page) return;
      const at = own.getBoundingClientRect();
      const content = page.getBoundingClientRect();
      setStyle({
        left: content.left - at.left,
        width: content.width,
        ["--s-info-arrow" as string]: `${at.left - content.left + at.width / 2 - 6}px`,
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, active]);
  return active ? style : undefined;
}

export function Info({ field, info }: { field: string; info: InfoState }) {
  const copy = INFO[field];
  const isPhone = useIsPhone();
  const anchor = useRef<HTMLSpanElement>(null);
  const open = info.open === field;
  const phoneStyle = usePhoneCardPlacement(anchor, isPhone && open && copy !== undefined);
  if (!copy) return null;
  return (
    <span className="relative inline-flex" ref={anchor}>
      <button
        type="button"
        className={`s-info-btn ${INFO_BUTTON} ${open ? "text-accent-600 [background:var(--color-accent-100)]" : "text-ink-50 [background:none]"}`}
        aria-label={`About ${copy.title}`}
        aria-expanded={open}
        onClick={() => info.toggle(field)}
      >
        <InfoIcon size={15} weight={open ? "fill" : "regular"} />
      </button>
      {open && (
        <span
          className={`s-info ${POPOVER}`}
          role="note"
          aria-label={copy.title}
          style={phoneStyle}
        >
          {isPhone && (
            <button
              type="button"
              className="absolute top-[2px] right-[2px] grid h-[44px] w-[44px] place-items-center rounded-pill p-0 text-ink-60 [background:none] [border:0]"
              aria-label={`Close ${copy.title}`}
              onClick={() => info.toggle(field)}
            >
              <XIcon size={16} />
            </button>
          )}
          <span className="mb-[4px]! text-[13.5px] font-bold">{copy.title}</span>
          <span className="mb-[6px]!">{copy.what}</span>
          <span className="text-ink-78">
            <strong>If you change it: </strong>
            {copy.effect}
          </span>
          <span className="mt-[8px]! font-mono text-[11.5px] [overflow-wrap:anywhere] text-ink-52">
            {copy.source}
          </span>
        </span>
      )}
    </span>
  );
}
