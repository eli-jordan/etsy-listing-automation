import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import type { ReactNode } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ZoomImage } from "../../components/ZoomImage";
import type { ListingDetail } from "../../types";
import { questionCount, sampleCount, type SetupCounts } from "./perOrder";
import "./designSource.css";

const HINTS: Record<ListingDetail["kind"], string> = {
  stock: "Every order prints the file you choose here.",
  custom:
    "The buyer sends a photo on Etsy. Each order gets its own design, and you pick the proof.",
};

/**
 * Where a listing's design comes from, at the top of its design section: **One design file**
 * (the picker below) or **Designed per order** (each buyer's photo, set up on the Customisation
 * tab). Once the listing deployed as its kind the switch is disabled and says why.
 */
export function DesignSource({
  kind,
  lockReason,
  onPick,
  children,
}: {
  kind: ListingDetail["kind"];
  /** Why `kind` can't change any more; `null` while it can. */
  lockReason: string | null;
  onPick: (kind: ListingDetail["kind"]) => void;
  children: ReactNode;
}) {
  const locked = lockReason !== null;
  const option = (value: ListingDetail["kind"], icon: ReactNode, label: string) => {
    const on = kind === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={on}
        disabled={locked && !on}
        title={locked && !on ? lockReason : undefined}
        className={on ? "design-source__opt design-source__opt--on" : "design-source__opt"}
        onClick={() => {
          if (!on) onPick(value);
        }}
      >
        {icon}
        {label}
      </button>
    );
  };
  return (
    <section className="design-source" aria-label="Design">
      <div className="design-source__head">
        <div
          className="design-source__seg"
          role="radiogroup"
          aria-label="Where the design comes from"
        >
          {option("stock", <ImageIcon weight="bold" aria-hidden="true" />, "One design file")}
          {option(
            "custom",
            <UserFocusIcon weight="bold" aria-hidden="true" />,
            "Designed per order",
          )}
        </div>
        <span
          className={
            locked ? "design-source__hint design-source__hint--locked" : "design-source__hint"
          }
        >
          {lockReason ?? HINTS[kind]}
        </span>
      </div>
      {children}
    </section>
  );
}

/** What stands where the design picker was while the listing designs per order: the style
 * reference, how far the setup has got, and the way to the Customisation tab. */
export function CustomSummary({
  styleReference,
  styleUrl,
  counts,
  onOpen,
}: {
  /** `custom.style_reference`, or `null` when none is set. */
  styleReference: string | null;
  /** Where its picture loads from; `null` when it can't be shown yet. */
  styleUrl: string | null;
  counts: SetupCounts;
  onOpen: () => void;
}) {
  const styled = styleReference !== null;
  const started = styled || counts.questions > 0;
  return (
    <div className="design-strip__card design-source__summary">
      <span
        className={
          styleUrl === null
            ? "design-source__thumb design-source__thumb--empty"
            : "design-source__thumb"
        }
      >
        {styleUrl === null ? (
          <UserFocusIcon size={26} aria-hidden="true" />
        ) : (
          <ZoomImage full={styleUrl} label="the style reference" fill>
            <img src={styleUrl} alt="Style reference" />
          </ZoomImage>
        )}
      </span>
      <div className="design-source__text">
        <div className="design-row__title">For every order</div>
        <div className="design-row__name">A design made from the buyer&rsquo;s photo</div>
        <ul className="design-source__counts">
          <li className={styled ? "" : "design-source__todo"}>
            {styled ? `Style: ${styleReference.split("/").pop() ?? ""}` : "Style not set"}
          </li>
          <li className={counts.questions > 0 ? "" : "design-source__todo"}>
            {questionCount(counts.questions)}
          </li>
          {counts.samples !== null && <li>{sampleCount(counts.samples)}</li>}
        </ul>
      </div>
      <button
        type="button"
        className={started ? "btn-like btn-sm" : "btn-like btn-like--primary btn-sm"}
        onClick={onOpen}
      >
        {started ? "Edit in Customisation" : "Set up in Customisation"}{" "}
        <ArrowRightIcon weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Turning designed per order off on a listing with a setup: what stays, unused. */
export function TurnOffDialog({
  listing,
  kept,
  samples,
  onConfirm,
  onCancel,
}: {
  listing: string;
  kept: string[];
  samples: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const one = kept.length === 1;
  const listed = one
    ? (kept[0] ?? "")
    : `${kept.slice(0, -1).join(", ")} and ${kept[kept.length - 1] ?? ""}`;
  const subject = listed.charAt(0).toUpperCase() + listed.slice(1);
  const folder = samples ? `, and in listings/${listing}/samples/` : "";
  return (
    <ConfirmDialog
      title="Print one design file instead?"
      confirmLabel="Use one design file"
      details={`Kept in listing.yaml as the custom: block${folder}. The deploy check skips them while the listing prints one file. Once a listing is deployed it can’t change between the two: a custom listing’s Etsy listing has no Printify product behind it.`}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p>
        {one
          ? `Orders will print the file you choose. ${subject} stays with the listing, unused, so switching back brings it back.`
          : `Orders will print the file you choose. ${subject} stay with the listing, unused, so switching back brings them all back.`}
      </p>
    </ConfirmDialog>
  );
}
