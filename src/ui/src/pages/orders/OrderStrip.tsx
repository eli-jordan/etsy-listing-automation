import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import {
  type ComponentProps,
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { orderImageUrl, type OrderRow } from "../../api/orders";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useNow } from "../../hooks/useNow";
import { useIsPhone } from "../../phone/usePhone";
import type { NeedsYouQueue } from "./needsYouQueue";
import { buyerName, daysAfter, relativeDay } from "./orderText";
import { useOrdersAhead } from "./useOrdersAhead";

const DARK = "bg-text text-[#fff]";
const POINTED =
  "hover:[background:rgb(255_255_255/12%)] focus-visible:[outline:2px_solid_#fff] focus-visible:outline-offset-[-2px]";
const LINK = `no-underline [-webkit-tap-highlight-color:transparent] active:[background:rgb(255_255_255/20%)] ${POINTED}`;

/** The buyer's photo, or their initial. `className` gives its size and corners. */
function Face({ row, className }: { row: OrderRow; className: string }) {
  if (row.photo)
    return (
      <img
        className={`flex-none object-cover ${className}`}
        src={orderImageUrl(row.receipt, row.photo, "thumbnail")}
        alt=""
        draggable={false}
      />
    );
  return (
    <span
      className={`grid flex-none place-items-center font-semibold [background:rgb(255_255_255/17%)] ${className}`}
      aria-hidden="true"
    >
      {row.buyer_first_name?.[0] ?? "?"}
    </span>
  );
}

const ROUND = "size-[34px] rounded-[50%] text-base";
const STEP = "flex h-[44px] min-w-0 items-center rounded-[22px] text-base leading-[1.15]";

/** Goes to an order in the press that asks for it. The router's own way leaves the page to be drawn
 * later, and a browser holds that back until after its next frame, sometimes several. */
function useStep() {
  const navigate = useNavigate();
  const here = Number(useParams().receipt);
  return (receipt: number) => {
    if (receipt !== here) void navigate(`/orders/${receipt}`, { flushSync: true });
  };
}

/** A link that steps to an order; with a modifier key it opens elsewhere, as any link does. */
function StepLink({
  receipt,
  onClick,
  ...link
}: Omit<ComponentProps<typeof Link>, "to" | "onClick"> & {
  receipt: number;
  onClick?: () => void;
}) {
  const step = useStep();
  return (
    <Link
      {...link}
      to={`/orders/${receipt}`}
      draggable={false}
      onClick={(event) => {
        onClick?.();
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        step(receipt);
      }}
    />
  );
}

type Side = "previous" | "next";

const stepLabel = (row: OrderRow, side: Side) =>
  `${side === "previous" ? "Previous" : "Next"}: ${buyerName(row.buyer_first_name)}, ${row.label}`;

/** To the order on one side; at the end of the line, its arrow alone, dimmed. */
function Step({ row, side }: { row: OrderRow | undefined; side: Side }) {
  const back = side === "previous";
  const Caret = back ? CaretLeftIcon : CaretRightIcon;
  const caret = <Caret weight="bold" className="flex-none text-[17px]" aria-hidden="true" />;
  const place = `${STEP} gap-[9px] px-[10px] ${back ? "" : "justify-end text-right"}`;
  if (!row) return <span className={`${place} opacity-[0.35]`}>{caret}</span>;
  return (
    <StepLink
      className={`${place} text-inherit ${LINK}`}
      receipt={row.receipt}
      aria-label={stepLabel(row, side)}
      title={back ? "Previous (K)" : "Next (J)"}
    >
      {back && caret}
      <Face row={row} className={ROUND} />
      <span className="min-w-0 truncate">
        <span className="block text-xs font-normal opacity-80">{back ? "Previous" : "Next"}</span>
        <span className="font-semibold">{buyerName(row.buyer_first_name)}</span>
      </span>
      {!back && caret}
    </StepLink>
  );
}

/** Half of the phone's pill. It is as high as ⋯ beside it, and takes a finger 2 px above and
 * below that. */
function Arrow({ row, side }: { row: OrderRow | undefined; side: Side }) {
  const back = side === "previous";
  const Caret = back ? CaretLeftIcon : CaretRightIcon;
  const caret = <Caret weight="bold" size={18} aria-hidden="true" />;
  const place = `relative flex h-full w-[44px] items-center justify-center text-text ${back ? "rounded-l-pill" : "rounded-r-pill"}`;
  if (!row) return <span className={`${place} opacity-[0.35]`}>{caret}</span>;
  return (
    <StepLink
      className={`${place} [-webkit-tap-highlight-color:transparent] [transition:background-color_150ms] after:absolute after:inset-x-0 after:inset-y-[-2px] after:content-[''] active:bg-(--glass-fill-strong)`}
      receipt={row.receipt}
      aria-label={stepLabel(row, side)}
    >
      {caret}
    </StepLink>
  );
}

/** "ship in 4 days"; nothing once the parcel has gone. */
function shipping({ ship_by: due, shipped_at: gone }: OrderRow, now: number): string | null {
  if (due === null || gone !== null) return null;
  const late = daysAfter(due, new Date(now).toISOString()) < 0;
  return `${late ? "was due" : "ship"} ${relativeDay(due, now).toLowerCase()}`;
}

/** Everyone who needs the seller, up to six to a row. Rows that don't fit scroll, and while the
 * panel is open the order on screen is the one in the middle. */
function People({
  rows,
  receipt,
  open,
  onChosen,
}: {
  rows: OrderRow[];
  receipt: number;
  open: boolean;
  onChosen: () => void;
}) {
  const now = useNow();
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const here = list.current?.querySelector("[aria-current]");
    if (!open || !list.current || !here) return;
    // Not scrollIntoView, which would scroll the page as well.
    const [panel, person] = [list.current.getBoundingClientRect(), here.getBoundingClientRect()];
    list.current.scrollTop += person.top - panel.top - (panel.height - person.height) / 2;
  }, [open, receipt]);
  return (
    <ol
      ref={list}
      aria-label="Everyone who needs you"
      style={{ "--across": Math.min(rows.length, 6) } as CSSProperties}
      className={`mx-auto my-0 grid w-fit max-w-full min-w-[min(372px,100%)] max-h-[min(330px,60vh)] list-none grid-cols-[repeat(var(--across),minmax(0,96px))] justify-center gap-[4px] overflow-y-auto rounded-[20px] p-[8px] [box-shadow:0_12px_36px_rgb(32_30_29/34%)] ${DARK}`}
    >
      {rows.map((row) => {
        const here = row.receipt === receipt;
        const ships = shipping(row, now);
        return (
          <li key={row.receipt}>
            <StepLink
              receipt={row.receipt}
              aria-current={here ? "page" : undefined}
              onClick={onChosen}
              className={`flex h-full flex-col items-center rounded-[14px] px-px pt-[6px] pb-[8px] text-center text-sm leading-[1.3] text-inherit ${LINK} ${here ? "[background:rgb(255_255_255/12%)]" : ""}`}
            >
              <Face
                row={row}
                className={`size-[64px] rounded-[13px] text-base ${here ? "[box-shadow:0_0_0_2px_var(--color-text),0_0_0_4px_var(--color-accent-400)]" : ""}`}
              />
              <strong className="mt-[7px] w-full truncate text-md leading-[1.25]">
                {buyerName(row.buyer_first_name)}
              </strong>
              <span className="opacity-85">{row.label}</span>
              {ships && <span className="opacity-85">{ships}</span>}
            </StepLink>
          </li>
        );
      })}
    </ol>
  );
}

const FIELD = "input, textarea, select, [contenteditable='true']";
const DIALOG = "[role=dialog], [role=alertdialog]";

/** `J` to the next order and `K` to the previous one, a press at a time. */
function useStepKeys({ previous, next }: NeedsYouQueue) {
  const step = useStep();
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    const to = { j: next, k: previous }[event.key.toLowerCase()];
    if (!to || (event.target as Element).closest?.(FIELD) || document.querySelector(DIALOG)) return;
    step(to.receipt);
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}

/** From one order that needs the seller to the next: a dark bar over the foot of the left column
 * with everyone in a panel above it, or on a phone a glass pill of two arrows beside ⋯
 * (interactions, *The strip*). It stays mounted from order to order, so Next stays under the
 * pointer. */
export function OrderStrip({ receipt, queue }: { receipt: number; queue: NeedsYouQueue }) {
  const { previous, next } = queue;
  const phone = useIsPhone();
  useStepKeys(queue);
  const loaded = useOrdersAhead(
    receipt,
    [next, previous].flatMap((row) => row?.receipt ?? []),
  );
  if (phone)
    return (
      <nav
        aria-label="Orders that need you"
        className="ox-pill glass-clear fixed top-(--phone-pin-top) right-[calc(var(--phone-pin-right)+48px)] z-[62] flex h-[40px] rounded-pill"
      >
        <Arrow row={previous} side="previous" />
        <Arrow row={next} side="next" />
      </nav>
    );
  return <Bar receipt={receipt} queue={queue} loaded={loaded} />;
}

/** The desktop's bar, and the panel above it. The panel opens when the pointer moves over the
 * strip, never because a new page put the strip under a pointer that is still. `loaded`: the
 * order on screen has its pictures, so the panel may load its own. */
function Bar({
  receipt,
  queue,
  loaded,
}: {
  receipt: number;
  queue: NeedsYouQueue;
  loaded: boolean;
}) {
  const [open, setOpen] = useState(false);
  const strip = useRef<HTMLElement>(null);
  // Where the pointer is: over the strip, and whether the panel was shut under it.
  const pointer = useRef({ over: false, shut: false });
  const shut = useCallback(() => {
    pointer.current.shut = pointer.current.over;
    setOpen(false);
  }, []);
  useMenuDismiss(open, strip, shut);
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch" || (event.movementX === 0 && event.movementY === 0)) return;
    pointer.current.over = true;
    if (!pointer.current.shut) setOpen(true);
  };
  const onPointerLeave = () => {
    pointer.current = { over: false, shut: false };
    setOpen(false);
  };
  return (
    <div className="sticky bottom-0 z-20 mt-auto h-0 flex-none">
      <nav
        ref={strip}
        aria-label="Orders that need you"
        className="pointer-events-none absolute bottom-(--space-6) left-0 flex w-full justify-center two-columns:w-(--left-column)"
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        onFocus={(event) => event.target.matches(":focus-visible") && setOpen(true)}
        onBlur={(event) => event.currentTarget.contains(event.relatedTarget) || setOpen(false)}
      >
        <div
          className={`pointer-events-auto grid h-[52px] w-[372px] max-w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center rounded-[26px] p-[4px] select-none [box-shadow:0_8px_28px_rgb(32_30_29/30%)] ${DARK}`}
        >
          <Step row={queue.previous} side="previous" />
          <button
            type="button"
            aria-expanded={open}
            className={`rounded-[14px] px-[10px] py-[6px] text-md font-semibold whitespace-nowrap tabular-nums text-inherit [background:none] [border:0] ${POINTED}`}
            // The pointer that presses it has opened the panel already.
            onClick={() => setOpen((was) => pointer.current.over || !was)}
          >
            {queue.count}
          </button>
          <Step row={queue.next} side="next" />
        </div>
        <div
          className={`absolute bottom-full w-[min(604px,100%)] pb-[8px] motion-reduce:[transition:none] ${open ? "pointer-events-auto [transition:opacity_120ms,transform_160ms_cubic-bezier(0.2,0.8,0.3,1)]" : "invisible opacity-0 [transform:translateY(8px)] [transition:opacity_120ms,transform_160ms_cubic-bezier(0.2,0.8,0.3,1),visibility_0s_120ms]"}`}
        >
          {(open || loaded) && (
            <People rows={queue.rows} receipt={receipt} open={open} onChosen={shut} />
          )}
        </div>
      </nav>
    </div>
  );
}
