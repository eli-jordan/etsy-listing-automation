import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DiamondIcon } from "@phosphor-icons/react/dist/csr/Diamond";
import type { ReactNode } from "react";
import { isInMedia, missingColours, templateEntries } from "../../media";
import { TemplateRow } from "../../mockups/TemplateLocator";
import type { ListingDetail, TemplateSummary } from "../../types";
import type { Focus } from "./focus";
import { Switch } from "../../components/ui/Switch";
import { Chip } from "../../components/ui/Chip";

export interface TemplateActions {
  onToggleTemplate: (template: string, colour: string | null) => void;
  onAddMissingColours: (template: string) => void;
  onToggleSwatchSource: (template: string) => void;
  onFocus: (focus: Focus) => void;
}

/** A phone image page's rendering (seller review): ✓ chips, its Design position button second,
 * and the swatch switch as a card of its own that says what turning it on adds. */
interface PhoneBody {
  position: ReactNode;
}

function ColourChip({
  template,
  colour,
  inListing,
  phone,
  onToggleTemplate,
  onFocus,
}: {
  template: string;
  colour: string;
  inListing: boolean;
  phone: boolean;
} & Pick<TemplateActions, "onToggleTemplate" | "onFocus">) {
  return (
    <Chip
      on={inListing}
      onClick={() => onToggleTemplate(template, colour)}
      onMouseEnter={() => onFocus({ kind: "template", template, colour })}
      {...(phone
        ? {
            className:
              "aria-pressed:border-accent! aria-pressed:bg-accent-100! aria-pressed:font-semibold aria-pressed:text-text!",
          }
        : {})}
    >
      {colour}
      {phone && inListing && <CheckIcon weight="bold" aria-hidden="true" />}
    </Chip>
  );
}

function swatchSubtitle(template: string, swatchTemplate: string | null): string {
  if (swatchTemplate === template) return "Etsy shows these beside each colour option";
  return swatchTemplate ? `Currently using ${swatchTemplate}` : "Off — no swatch images sent";
}

function SwatchCoverage({ colours, uncovered }: { colours: number; uncovered: string[] }) {
  if (uncovered.length === 0) {
    return <span className="swatch-status swatch-status--ok">{`All ${colours} covered`}</span>;
  }
  const one = uncovered.length === 1;
  return (
    <>
      <span className="swatch-status swatch-status--warn">
        {`${colours - uncovered.length} of ${colours} covered`}
      </span>
      <p className="swatch-note">
        {uncovered.join(", ")} {one ? "has" : "have"} no image here — Etsy keeps{" "}
        {one ? "that swatch" : "those swatches"} empty.
      </p>
    </>
  );
}

/** The swatch switch. A phone draws it as a card of its own that says what turning it on does,
 * which there is the one way to add every missing colour at once. */
function SwatchSource({
  template,
  swatchTemplate,
  colours,
  missing,
  phone = false,
  onToggleSwatchSource,
}: {
  template: string;
  swatchTemplate: string | null;
  colours: number;
  missing: string[];
  phone?: boolean;
  onToggleSwatchSource: (template: string) => void;
}) {
  const on = swatchTemplate === template;
  const toggle = (
    <Switch
      checked={on}
      onChange={() => onToggleSwatchSource(template)}
      labelledBy={`swatch-${template}`}
    />
  );
  const coverage = on && <SwatchCoverage colours={colours} uncovered={missing} />;
  if (phone) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-divider bg-bg p-3">
        <div className="flex items-center gap-3">
          <DiamondIcon size={20} className="flex-none text-accent" aria-hidden="true" />
          <span className="flex min-w-0 flex-1 flex-col" id={`swatch-${template}`}>
            <span className="font-semibold">Use for Etsy colour swatches</span>
            <span className="text-sm text-ink-soft">
              {phoneSwatchSubtitle(on, missing.length, swatchTemplate)}
            </span>
          </span>
          {toggle}
        </div>
        {coverage}
      </div>
    );
  }
  return (
    <div className="tmpl-swatch">
      <div className="tmpl-swatch__row">
        <span className="tmpl-swatch__label" id={`swatch-${template}`}>
          Use for Etsy colour swatches
          <span className="tmpl-swatch__sub">{swatchSubtitle(template, swatchTemplate)}</span>
        </span>
        {toggle}
      </div>
      {coverage}
    </div>
  );
}

function phoneSwatchSubtitle(on: boolean, missing: number, swatchTemplate: string | null): string {
  if (on) return "On · Etsy shows these beside each colour option";
  if (missing > 0) {
    return `Off · turning it on adds the ${missing} missing colour${missing === 1 ? "" : "s"}`;
  }
  return swatchTemplate ? `Off · currently using ${swatchTemplate}` : "Off · no swatch images sent";
}

function ColourMatrixBody({
  template,
  detail,
  inCount,
  swatchTemplate,
  actions,
  phone,
}: {
  template: string;
  detail: ListingDetail;
  inCount: number;
  swatchTemplate: string | null;
  actions: TemplateActions;
  phone: PhoneBody | undefined;
}) {
  const missing = missingColours(detail.media, detail.colors, template);
  const chips = detail.colors.map((colour) => (
    <ColourChip
      key={colour}
      template={template}
      colour={colour}
      inListing={isInMedia(detail.media, template, colour)}
      phone={phone !== undefined}
      onToggleTemplate={actions.onToggleTemplate}
      onFocus={actions.onFocus}
    />
  ));
  if (phone !== undefined) {
    return (
      <>
        <p className="hint m-0">Everything here applies to every colour of this template.</p>
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-semibold">Colours in the gallery</span>
          <span className="text-sm text-ink-soft">{`${detail.colors.length - missing.length} of ${detail.colors.length}`}</span>
        </div>
        <div className="chips">{chips}</div>
        {phone.position}
        <SwatchSource
          template={template}
          swatchTemplate={swatchTemplate}
          colours={detail.colors.length}
          missing={missing}
          phone
          onToggleSwatchSource={actions.onToggleSwatchSource}
        />
      </>
    );
  }
  return (
    <>
      <div className="chips">
        {/* The listing's own colours, not `t.colours`: a template whose photos
            share a filename prefix reports each whole stem (`{template}-{colour}`)
            as its colour, while `media[]` stores the listing's bare slug. */}
        {chips}
      </div>

      {missing.length > 1 && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => actions.onAddMissingColours(template)}
        >
          + Add all {missing.length} remaining colours
        </button>
      )}
      {detail.colors.length > 0 && missing.length === 0 && (
        <p className="loc-tmpl__note">Every colour this listing sells is already in the reel.</p>
      )}

      {inCount > 0 && (
        <SwatchSource
          template={template}
          swatchTemplate={swatchTemplate}
          colours={detail.colors.length}
          missing={missing}
          onToggleSwatchSource={actions.onToggleSwatchSource}
        />
      )}
    </>
  );
}

function FixedTemplateBody({
  template,
  detail,
  onToggleTemplate,
}: {
  template: TemplateSummary;
  detail: ListingDetail;
  onToggleTemplate: TemplateActions["onToggleTemplate"];
}) {
  const inListing = isInMedia(detail.media, template.name, null);
  return (
    <>
      <p className="loc-tmpl__note">
        {template.kind === "multiple"
          ? "One photo showing several colours at once — it carries no colour of its own."
          : "One fixed photo, the same for every colour."}
      </p>
      <button
        type="button"
        className={inListing ? "btn btn-secondary btn-sm" : "btn btn-primary btn-sm"}
        onClick={() => onToggleTemplate(template.name, null)}
      >
        {inListing ? "Remove from listing" : "+ Add"}
      </button>
    </>
  );
}

/** A template's colours, its add-all and its swatch switch: in the locator's row on a desktop, and
 * on a phone's image page (plan P9), drawn there as `phone` says. */
export function TemplateBody({
  template,
  detail,
  inCount,
  swatchTemplate,
  actions,
  phone,
}: {
  template: TemplateSummary;
  detail: ListingDetail;
  inCount: number;
  swatchTemplate: string | null;
  actions: TemplateActions;
  phone?: PhoneBody;
}) {
  if (template.kind !== "colour-matrix") {
    return (
      <FixedTemplateBody
        template={template}
        detail={detail}
        onToggleTemplate={actions.onToggleTemplate}
      />
    );
  }
  if (detail.colors.length === 0) {
    return (
      <>
        <p className="loc-tmpl__note">Pick colours on Variants first.</p>
        {phone?.position}
      </>
    );
  }
  return (
    <ColourMatrixBody
      template={template.name}
      detail={detail}
      inCount={inCount}
      swatchTemplate={swatchTemplate}
      actions={actions}
      phone={phone}
    />
  );
}

export function LocatorTemplate({
  template,
  detail,
  open,
  onToggleOpen,
  swatchTemplate,
  actions,
}: {
  template: TemplateSummary;
  detail: ListingDetail;
  open: boolean;
  onToggleOpen: () => void;
  swatchTemplate: string | null;
  actions: TemplateActions;
}) {
  const inCount = templateEntries(detail.media, template.name);
  const focusColour = template.kind === "colour-matrix" ? (detail.colors[0] ?? null) : null;
  return (
    <TemplateRow
      template={template}
      open={open}
      onToggleOpen={onToggleOpen}
      onHover={() =>
        actions.onFocus({ kind: "template", template: template.name, colour: focusColour })
      }
      badge={inCount > 0 ? `${inCount} in listing` : null}
    >
      <TemplateBody
        template={template}
        detail={detail}
        inCount={inCount}
        swatchTemplate={swatchTemplate}
        actions={actions}
      />
    </TemplateRow>
  );
}
