import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { stageBlocked, type PlanDTO, type RenderSnapshot } from "../../types";
import { sceneSource } from "../../media";
import { Callouts, type Relink } from "../deploy/Callouts";
import { ComparisonView } from "../deploy/ComparisonView";
import { buildComparison, type Comparison, type DriftedField } from "../deploy/comparison";
import { scrollToDriftRow } from "../deploy/driftRowAnchor";
import { PriceTable } from "../deploy/PriceTable";
import { StepStrip } from "../deploy/StepStrip";
import type { DrawerBounds } from "./drawerSheet";
import { GROUP_LABELS } from "./batchDeployView";
import type { BatchListingState } from "./batchDeployState";
import { useDrawerSwipe } from "./useDrawerSwipe";
import { useIsPhone } from "../../phone/usePhone";

export type BatchDrawerMode = "review" | "applying" | "applied";

const NO_PREVIEWS: ReadonlySet<string> = new Set();

function dialogIsOpen(dialog: HTMLDialogElement): boolean {
  return dialog.open || dialog.hasAttribute("open");
}

function closeNativeDialog(dialog: HTMLDialogElement) {
  if (!dialogIsOpen(dialog)) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

function openNativeDialog(dialog: HTMLDialogElement) {
  if (dialogIsOpen(dialog)) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

const FALLBACK_COLLAPSED_GAP = 32;
const FALLBACK_EXPANDED_GAP = 16;
const MINIMUM_HEIGHT_RATIO = 0.3;

function cssPixels(element: HTMLElement, property: string, fallback: number): number {
  const value = Number.parseFloat(getComputedStyle(element).getPropertyValue(property));
  return Number.isFinite(value) ? value : fallback;
}

function drawerBounds(panel: HTMLElement): DrawerBounds {
  const viewportHeight = window.innerHeight;
  const collapsedGap = cssPixels(panel, "--space-8", FALLBACK_COLLAPSED_GAP);
  const expandedGap = cssPixels(panel, "--space-4", FALLBACK_EXPANDED_GAP);
  const collapsed = Math.min(viewportHeight * 0.74, viewportHeight - collapsedGap);
  return {
    minimum: Math.min(viewportHeight * MINIMUM_HEIGHT_RATIO, collapsed),
    collapsed,
    expanded: Math.min(viewportHeight * 0.92, viewportHeight - expandedGap),
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function focusableElements(dialog: HTMLDialogElement): HTMLElement[] {
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
    ),
  );
}

function drawerSummary(
  listing: BatchListingState | null,
  comparison: ReturnType<typeof buildComparison> | null,
): string {
  if (listing?.planFailure !== null && listing?.planFailure !== undefined) {
    return listing.planFailure;
  }
  if (listing?.failureMessage !== null && listing?.failureMessage !== undefined) {
    return listing.failureMessage;
  }
  const blockedStage = listing?.plan?.stage_plans.find((stage) => stageBlocked(stage) !== null);
  const blocked = blockedStage === undefined ? null : stageBlocked(blockedStage);
  return blocked ?? (comparison?.impacts.join(" · ") || "No changes planned");
}

const STEP_HEADINGS: Record<BatchDrawerMode, string> = {
  applied: "What apply did",
  applying: "Live progress for this listing",
  review: "What apply will do",
};

/** Fixes the drawer offers for a listing's plan while it is under review. */
export interface ListingRemedies {
  /** Pins Printify's placement in the listing, so apply leaves the design where it is. */
  onUsePrintifyPlacement?: (field: DriftedField) => void;
  /** **Create it again** or **Unlink**, for a listing deleted on Etsy. */
  onRelink?: (choice: Relink) => void;
}

function appliedCleanly(listing: BatchListingState): boolean {
  return listing.failureMessage === null && listing.planFailure === null && !listing.stale;
}

function DrawerPlan({
  name,
  listing,
  plan,
  comparison,
  mode,
  renderSnapshot,
  collapsed,
  imageUrlForRef,
  remedies,
}: {
  name: string;
  listing: BatchListingState | null;
  plan: PlanDTO;
  comparison: Comparison;
  mode: BatchDrawerMode;
  renderSnapshot: RenderSnapshot | null;
  collapsed: boolean;
  imageUrlForRef: ((ref: string) => string | null) | undefined;
  remedies: ListingRemedies;
}) {
  const [openDrift, setOpenDrift] = useState<string | null>(null);
  const reviewing = mode === "review";
  const revealDrift = (field: DriftedField) => {
    if (field.expandable) setOpenDrift(field.key);
    scrollToDriftRow(field.key);
  };
  return (
    <>
      <Callouts
        plan={plan}
        comparison={comparison}
        applied={mode === "applied" && listing !== null && appliedCleanly(listing)}
        {...(reviewing && { onRevealDrift: revealDrift, ...remedies })}
      />
      <StepStrip
        plan={plan}
        stageRuntime={listing?.stageRuntime ?? {}}
        heading={STEP_HEADINGS[mode]}
      />
      <ComparisonView
        comparison={comparison}
        listing={{
          name,
          // The server resolves every layer from the saved listing;
          // nothing is edited here, so no version to key by.
          scene: sceneSource(name, ""),
        }}
        renderSnapshot={renderSnapshot}
        previewsWaiting={listing?.previewsWaiting ?? NO_PREVIEWS}
        collapsed={collapsed}
        etsyListingId={plan.etsy_listing_id}
        openDrift={openDrift}
        onOpenDriftChange={setOpenDrift}
        {...(imageUrlForRef === undefined ? {} : { imageUrlForRef })}
      />
      <PriceTable rows={comparison.priceRows} />
    </>
  );
}

export function BatchListingDrawer({
  open,
  name: shownName = null,
  listing,
  mode = "review",
  renderSnapshot = null,
  collapsed = false,
  imageUrlForRef,
  pending = null,
  footer = null,
  onClose,
  ...remedies
}: {
  open: boolean;
  /** The listing's name, before its run says anything about it. */
  name?: string | null;
  listing: BatchListingState | null;
  mode?: BatchDrawerMode;
  renderSnapshot?: RenderSnapshot | null;
  collapsed?: boolean;
  imageUrlForRef?: (ref: string) => string | null;
  /** Shown in place of a plan not made yet. */
  pending?: ReactNode;
  /** Under the body: a listing deploy's apply actions. */
  footer?: ReactNode;
  onClose: () => void;
} & ListingRemedies) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const suppressHandleClickRef = useRef(false);
  const [entered, setEntered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [drawerHeight, setDrawerHeight] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const name = shownName ?? listing?.listing ?? "Listing";
  const plan = listing?.plan ?? listing?.reviewedPlan ?? null;
  const titleId = `batch-drawer-title-${name.replace(/[^a-z0-9]+/gi, "-")}`;
  const comparison = useMemo(() => (plan === null ? null : buildComparison(plan)), [plan]);
  const category = GROUP_LABELS[listing?.group ?? "attention"];
  const summaryText = drawerSummary(listing, comparison);
  const isPhone = useIsPhone();
  const resetSideways = useEffectEvent((dialog: HTMLDialogElement) => {
    if (isPhone) dialog.scrollLeft = 0;
  });
  useDrawerSwipe(panelRef, {
    open,
    bounds: drawerBounds,
    onHeight: setDrawerHeight,
    onDragging: setDragging,
    onExpanded: setExpanded,
    onDismiss: onClose,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;

    if (open) {
      restoreFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      openNativeDialog(dialog);
      // Undo showModal()'s scroll to its focused control (sideways too, on a phone).
      dialog.scrollTop = 0;
      resetSideways(dialog);
      closeRef.current?.focus({ preventScroll: true });
      const frame = window.requestAnimationFrame(() => setEntered(true));
      return () => window.cancelAnimationFrame(frame);
    }

    closeNativeDialog(dialog);
    const frame = window.requestAnimationFrame(() => setEntered(false));
    const previous = restoreFocusRef.current;
    restoreFocusRef.current = null;
    previous?.focus();
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const focusable = focusableElements(dialog);
    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  function handleScrimClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  function handleHandlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    // useDrawerSwipe owns a finger's drag on a phone.
    if (isPhone && event.pointerType === "touch") return;
    const panel = panelRef.current;
    if (panel === null) return;
    const bounds = drawerBounds(panel);
    const measuredHeight = panel.getBoundingClientRect().height;
    dragRef.current = {
      startY: event.clientY,
      startHeight: clamp(
        measuredHeight || drawerHeight || (expanded ? bounds.expanded : bounds.collapsed),
        bounds.minimum,
        bounds.expanded,
      ),
    };
    suppressHandleClickRef.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handleHandlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (drag === null || panel === null) return;
    const bounds = drawerBounds(panel);
    const height = clamp(
      drag.startHeight - (event.clientY - drag.startY),
      bounds.minimum,
      bounds.expanded,
    );
    setDrawerHeight(height);
    setExpanded(height > (bounds.collapsed + bounds.expanded) / 2);
    if (Math.abs(event.clientY - drag.startY) >= 4) suppressHandleClickRef.current = true;
  }

  function handleHandlePointerEnd(event: PointerEvent<HTMLButtonElement>) {
    dragRef.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  function handleHandleClick() {
    if (suppressHandleClickRef.current) {
      suppressHandleClickRef.current = false;
      return;
    }
    const panel = panelRef.current;
    if (panel === null) return;
    const nextExpanded = !expanded;
    setExpanded(nextExpanded);
    const bounds = drawerBounds(panel);
    setDrawerHeight(nextExpanded ? bounds.expanded : bounds.collapsed);
  }

  return (
    <dialog
      ref={dialogRef}
      className="batch-drawer-dialog w-full h-full max-w-none max-h-none m-0 p-0 [border:0] [background:transparent] text-text overflow-hidden backdrop:[background:transparent]"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-hidden={!open}
      onClick={handleScrimClick}
      onKeyDown={handleKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`batch-drawer-panel absolute right-0 bottom-0 left-[var(--shell-sidebar-width)] flex flex-col [border-top:1px_solid_var(--color-divider)] rounded-t-md bg-bg [box-shadow:var(--shadow-lg)] [@media(max-width:1000px)]:left-0 phone:rounded-t-[18px] motion-reduce:[transition:none] motion-reduce:[&_.dv-spinner]:[animation:none] ${expanded ? "batch-drawer-panel--expanded h-[min(92vh,calc(100vh-var(--space-4)))]" : "h-[min(74vh,calc(100vh-var(--space-8)))]"} ${entered ? "[transform:translateY(0)]" : ""} ${dragging ? "[transition:none]" : ""}`}
        style={drawerHeight === null ? undefined : { height: `${drawerHeight}px` }}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="batch-drawer__head flex items-start justify-between gap-3 px-6 pt-6 pb-3 [border-bottom:1px_solid_var(--color-divider)] [&_h2]:[margin:var(--space-1)_0] [&_h2]:text-lg [&_h2]:[overflow-wrap:anywhere] [&_p]:m-0 [&_p]:text-md [&_p]:text-ink-soft phone:px-3 phone:pt-[26px] phone:[&_.btn]:min-h-[40px] phone:[&>div]:min-w-0 phone:[&>div]:[overflow-wrap:anywhere]">
          <div>
            <span className="eyebrow">{category}</span>
            <h2 id={titleId}>{name}</h2>
            <p>{summaryText}</p>
          </div>
          <button ref={closeRef} type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </header>
        <button
          type="button"
          className="batch-drawer__handle group/handle absolute top-0 left-1/2 grid place-items-center w-8 h-6 mt-2 mx-0 mb-0 p-0 [border:0] [background:transparent] cursor-ns-resize touch-none [transform:translateX(-50%)] phone:w-full phone:h-[22px] phone:m-0"
          aria-label={expanded ? "Collapse drawer" : "Expand drawer"}
          aria-expanded={expanded}
          aria-controls={`${titleId}-panel`}
          onClick={handleHandleClick}
          onPointerDown={handleHandlePointerDown}
          onPointerMove={handleHandlePointerMove}
          onPointerUp={handleHandlePointerEnd}
          onPointerCancel={handleHandlePointerEnd}
        >
          <span
            className="block w-8 h-1 rounded-pill bg-neutral-400 [transition:background-color_0.12s_ease] group-hover/handle:bg-text group-focus-visible/handle:bg-text phone:w-[40px] phone:h-[5px] phone:bg-ink-22"
            aria-hidden="true"
          />
        </button>
        <div
          id={`${titleId}-panel`}
          className="batch-drawer__body grid min-h-0 flex-[1_1_auto] auto-rows-max [align-content:start] gap-4 overflow-y-auto px-6 pt-4 pb-6 [overscroll-behavior:contain] [scrollbar-gutter:stable] [touch-action:pan-y] phone:px-3 phone:pb-[calc(var(--space-6)+env(safe-area-inset-bottom,0px))]"
        >
          {plan === null || comparison === null ? (
            (pending ?? (
              <div className="grid gap-2 rounded-sm border border-divider bg-neutral-100 p-6 [&_h3]:m-0 [&_p]:m-0 [&_p]:text-ink-soft">
                <h3>{name}</h3>
                <p>The reviewed plan is no longer available for this listing.</p>
              </div>
            ))
          ) : (
            <DrawerPlan
              name={name}
              listing={listing}
              plan={plan}
              comparison={comparison}
              mode={mode}
              renderSnapshot={renderSnapshot}
              collapsed={collapsed}
              imageUrlForRef={imageUrlForRef}
              remedies={remedies}
            />
          )}
        </div>
        {footer !== null && (
          <div className="batch-drawer__foot grid flex-none gap-3 px-6 pt-3 pb-4 [border-top:1px_solid_var(--color-divider)] phone:px-3 phone:pb-[calc(var(--space-3)+env(safe-area-inset-bottom,0px))]">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
