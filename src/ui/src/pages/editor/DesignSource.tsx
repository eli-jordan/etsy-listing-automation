import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ZoomImage } from "../../components/ZoomImage";
import { StateIcon } from "../../components/ui/StateIcon";
import { KICKER, PANEL } from "../../phone/GlassDetail";
import { useIsPhone } from "../../phone/usePhone";
import type { ListingDetail } from "../../types";
import { questionCount, sampleCount, type SetupCounts } from "./perOrder";
import { CARD, ROW_NAME, ROW_TITLE } from "./designRow";

const OPT =
  "inline-flex items-center gap-[6px] px-[14px] py-[7px] [border:0] [font:500_14px_var(--font-body)] [&+&]:[border-left:1px_solid_var(--color-divider)] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-[-2px] phone:min-h-[44px] phone:flex-[1_1_0] phone:justify-center phone:px-2 phone:py-0 phone-landscape:min-h-[40px] phone-landscape:flex-none";
const OPT_ON = `${OPT} cursor-default text-[#fff] [background:var(--color-accent)]`;
const OPT_OFF = `${OPT} cursor-pointer text-text [background:transparent] hover:not-disabled:[background:var(--color-accent-100)] disabled:cursor-not-allowed disabled:text-ink-faint`;
const THUMB =
  "flex h-[64px] w-[64px] flex-none items-center justify-center overflow-hidden rounded-sm [&_img]:h-full [&_img]:w-full [&_img]:object-cover";
const SUMMARY_BUTTON = "btn btn-sm phone:min-h-[44px] phone:flex-[1_0_100%] phone:justify-center";
const TODO = "design-source__todo font-semibold text-accent-700";

/**
 * Where a listing's design comes from, at the top of its design section: **One design file**
 * (the picker below) or **Designed per order** (each buyer's photo, set up on the Customisation
 * tab). Once the listing deployed as its kind the other option is disabled, its tooltip saying why.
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
  const phone = useIsPhone();
  // On a phone, designing per order asks first (spec R6, plan PR 6); the desktop switches at
  // once (P1).
  const [asking, setAsking] = useState(false);
  const option = (value: ListingDetail["kind"], icon: ReactNode, label: string) => {
    const on = kind === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={on}
        disabled={locked && !on}
        title={locked && !on ? lockReason : undefined}
        className={on ? OPT_ON : OPT_OFF}
        onClick={() => {
          if (on) return;
          if (phone && value === "custom") setAsking(true);
          else onPick(value);
        }}
      >
        {icon}
        {label}
      </button>
    );
  };
  return (
    <section
      className="design-source mb-4 flex flex-col gap-2 pb-3 [border-bottom:1px_solid_var(--color-divider)] [&_.design-select]:mb-0 [&_.design-select]:pb-0 [&_.design-select]:[border-bottom:0]"
      aria-label="Design"
    >
      <div className="flex items-center gap-3 phone:flex-col phone:items-stretch phone:gap-1 phone-landscape:flex-row phone-landscape:items-center phone-landscape:gap-2">
        <div
          className="inline-flex flex-none overflow-hidden rounded-[4px] border border-divider bg-neutral-100 phone:flex phone-landscape:inline-flex"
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
      </div>
      {/* A phone has no tooltip to say why the other option is off. */}
      {phone && locked && <p className="hint m-0">{lockReason}</p>}
      {children}
      {asking && (
        <ConfirmDialog
          title="Design each order?"
          confirmLabel="Design each order"
          onConfirm={() => {
            setAsking(false);
            onPick("custom");
          }}
          onCancel={() => setAsking(false)}
        >
          <p className="m-0">
            Each order gets its own design, drawn from the buyer&rsquo;s answers (a photo, a name)
            and approved by you before it prints. This listing becomes a custom listing.
          </p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm text-ink-muted">
            {CUSTOM_CHANGES.map((change) => (
              <li key={change} className="flex gap-2">
                <CheckIcon weight="bold" className="mt-[3px] flex-none" aria-hidden="true" />
                {change}
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </section>
  );
}

const CUSTOM_CHANGES = [
  "The current design becomes the style reference.",
  "Customisation and Buyer messages join the sections: buyer questions, samples, the messages sent per order.",
  "Mockups print a sample until you deploy; each order then gets its own proof.",
];

function StyleThumb({
  styleUrl,
  stylePreviewUrl,
  styleFullUrl,
}: {
  styleUrl: string | null;
  stylePreviewUrl?: string | null;
  styleFullUrl?: string | null;
}) {
  if (styleUrl === null) {
    return (
      <span
        className={`design-source__thumb--empty ${THUMB} text-ink-soft [background:transparent] [border:1.5px_dashed_color-mix(in_srgb,var(--color-text)_30%,transparent)]`}
      >
        <UserFocusIcon size={26} aria-hidden="true" />
      </span>
    );
  }
  const preview = stylePreviewUrl ? { preview: stylePreviewUrl } : {};
  const placeholder = styleFullUrl || stylePreviewUrl ? { placeholder: styleUrl } : {};
  return (
    <span className={`${THUMB} [background:var(--color-surface)]`}>
      <ZoomImage
        full={styleFullUrl ?? styleUrl}
        {...preview}
        {...placeholder}
        label="the style reference"
        fill
      >
        <img src={styleUrl} alt="Style reference" />
      </ZoomImage>
    </span>
  );
}

/** What stands where the design picker was while the listing designs per order: the style
 * reference, how far the setup has got, and the way to the Customisation tab. */
export function CustomSummary({
  styleReference,
  styleUrl,
  stylePreviewUrl,
  styleFullUrl,
  counts,
  onOpen,
}: {
  /** `custom.style_reference`, or `null` when none is set. */
  styleReference: string | null;
  /** Where its thumbnail loads from; `null` when it can't be shown yet. */
  styleUrl: string | null;
  /** Fit-to-screen WebP URL for Lightbox; defaults to `styleFullUrl ?? styleUrl`. */
  stylePreviewUrl?: string | null;
  /** Untouched file URL for Lightbox 1:1; defaults to `styleUrl`. */
  styleFullUrl?: string | null;
  counts: SetupCounts;
  onOpen: () => void;
}) {
  const styled = styleReference !== null;
  const started = styled || counts.questions > 0;
  const phone = useIsPhone();
  const thumb = (
    <StyleThumb
      styleUrl={styleUrl}
      stylePreviewUrl={stylePreviewUrl ?? null}
      styleFullUrl={styleFullUrl ?? null}
    />
  );
  const open = (
    <button
      type="button"
      className={`${SUMMARY_BUTTON} ${started ? "btn-secondary" : "btn-primary"}`}
      onClick={onOpen}
    >
      {started ? "Edit in Customisation" : "Set up in Customisation"}{" "}
      <ArrowRightIcon weight="bold" aria-hidden="true" />
    </button>
  );
  if (phone) {
    const steps = [
      {
        label: "Style reference",
        done: styled,
        note: styled ? (styleReference.split("/").pop() ?? "") : "Style not set",
      },
      {
        label: "Buyer questions",
        done: counts.questions > 0,
        note: questionCount(counts.questions),
      },
      ...(counts.samples === null
        ? []
        : [{ label: "Samples", done: counts.samples > 0, note: sampleCount(counts.samples) }]),
    ];
    return (
      <div className="design-source__summary flex flex-col gap-3">
        <div className={PANEL}>
          <div className="flex items-center gap-3">
            {thumb}
            <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
              <span className={KICKER}>For every order</span>
              <b>A design made from the buyer&rsquo;s photo</b>
              <span className="text-sm text-ink-muted">
                Every order gets its own proof, drawn in this style.
              </span>
            </div>
          </div>
        </div>
        {/* Each step is set up on the Customisation section (interactions, *Design*). */}
        <ul aria-label="Set up" className="m-0 flex list-none flex-col gap-2 p-0">
          {steps.map((step) => (
            <li key={step.label} data-done={step.done}>
              <button
                type="button"
                className={`${PANEL} w-full text-left [border:none] font-body text-ink`}
                onClick={onOpen}
              >
                <span className="flex w-full items-center gap-3">
                  <StateIcon state={step.done ? "done" : "idle"} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b>{step.label}</b>
                    <span className={`text-sm ${step.done ? "text-ink-muted" : TODO}`}>
                      {step.note}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {open}
      </div>
    );
  }
  return (
    <div
      className={`${CARD} design-source__summary border-divider flex-row items-center gap-3 py-2 pr-3 pl-2 phone:flex-wrap`}
    >
      {thumb}
      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <div className={ROW_TITLE}>For every order</div>
        <div className={ROW_NAME}>A design made from the buyer&rsquo;s photo</div>
        <ul className="mx-0 mt-[2px] mb-0 flex list-none flex-wrap gap-x-3 gap-y-[4px] p-0 text-sm text-ink-muted [&_li+li]:before:mr-3 [&_li+li]:before:text-ink-faint [&_li+li]:before:content-['·']">
          <li className={styled ? "" : TODO}>
            {styled ? `Style: ${styleReference.split("/").pop() ?? ""}` : "Style not set"}
          </li>
          <li className={counts.questions > 0 ? "" : TODO}>{questionCount(counts.questions)}</li>
          {counts.samples !== null && <li>{sampleCount(counts.samples)}</li>}
        </ul>
      </div>
      {open}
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
