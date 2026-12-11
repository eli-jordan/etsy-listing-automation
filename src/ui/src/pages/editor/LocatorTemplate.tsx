import { useCallback, useRef, useState } from "react";
import { isMockup, missingColours } from "../../media";
import { TemplateRow } from "../../mockups/TemplateLocator";
import type { ListingDetail, TemplateSummary } from "../../types";
import type { Focus } from "./focus";
import { Switch } from "../../components/ui/Switch";
import { Chip } from "../../components/ui/Chip";
import { ChipMenu } from "./ChipMenu";
import { FULL_GALLERY, entriesFor, roomLeft } from "./mediaEdits";

export interface TemplateActions {
  onAddTemplate: (template: string, colour: string | null) => void;
  onRemoveAt: (index: number) => void;
  onAddMissingColours: (template: string) => void;
  onToggleSwatchSource: (template: string) => void;
  onFocus: (focus: Focus) => void;
}

function templateCount(detail: ListingDetail, template: string): number {
  return detail.media.filter((m) => isMockup(m) && m.template === template).length;
}

/** An unselected chip adds its colour's mockup; a selected one opens its menu and counts its
 * images past one (interactions, *The gallery strip*). */
function ColourChip({
  template,
  colour,
  detail,
  actions,
}: {
  template: string;
  colour: string;
  detail: ListingDetail;
  actions: TemplateActions;
}) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const close = useCallback(() => setAt(null), []);
  const chip = useRef<HTMLSpanElement>(null);
  const images = entriesFor(detail.media, template, colour);
  const click = () => {
    if (images.length === 0) actions.onAddTemplate(template, colour);
    else setAt(at ? null : (chip.current?.getBoundingClientRect() ?? null));
  };
  const then = (act: () => void) => () => {
    act();
    close();
  };
  return (
    <span
      ref={chip}
      className="inline-flex"
      // The menu closes on a press outside it; a press on its own chip is the chip's to toggle.
      onMouseDown={at ? (event) => event.stopPropagation() : undefined}
    >
      <Chip
        on={images.length > 0}
        onClick={click}
        onMouseEnter={() => actions.onFocus({ kind: "template", template, colour })}
      >
        {images.length > 1 ? `${colour} ·${images.length}` : colour}
      </Chip>
      {at && (
        <ChipMenu
          colour={colour}
          images={images}
          anchor={at}
          full={roomLeft(detail.media) === 0 ? FULL_GALLERY : null}
          onAdd={then(() => actions.onAddTemplate(template, colour))}
          onRemove={(index) => then(() => actions.onRemoveAt(index))()}
          onClose={close}
        />
      )}
    </span>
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

function SwatchSource({
  template,
  swatchTemplate,
  colours,
  missing,
  onToggleSwatchSource,
}: {
  template: string;
  swatchTemplate: string | null;
  colours: number;
  missing: string[];
  onToggleSwatchSource: (template: string) => void;
}) {
  const on = swatchTemplate === template;
  return (
    <div className="tmpl-swatch">
      <div className="tmpl-swatch__row">
        <span className="tmpl-swatch__label" id={`swatch-${template}`}>
          Use for Etsy colour swatches
          <span className="tmpl-swatch__sub">{swatchSubtitle(template, swatchTemplate)}</span>
        </span>
        <Switch
          checked={on}
          onChange={() => onToggleSwatchSource(template)}
          labelledBy={`swatch-${template}`}
        />
      </div>
      {on && <SwatchCoverage colours={colours} uncovered={missing} />}
    </div>
  );
}

function ColourMatrixBody({
  template,
  detail,
  inCount,
  swatchTemplate,
  actions,
}: {
  template: string;
  detail: ListingDetail;
  inCount: number;
  swatchTemplate: string | null;
  actions: TemplateActions;
}) {
  const missing = missingColours(detail.media, detail.colors, template);
  return (
    <>
      <div className="chips">
        {/* The listing's own colours, not `t.colours`: a template whose photos
            share a filename prefix reports each whole stem (`{template}-{colour}`)
            as its colour, while `media[]` stores the listing's bare slug. */}
        {detail.colors.map((colour) => (
          <ColourChip
            key={colour}
            template={template}
            colour={colour}
            detail={detail}
            actions={actions}
          />
        ))}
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
  actions,
}: {
  template: TemplateSummary;
  detail: ListingDetail;
  actions: TemplateActions;
}) {
  const [first] = entriesFor(detail.media, template.name, null);
  return (
    <>
      <p className="loc-tmpl__note">
        {template.kind === "multiple"
          ? "One photo showing several colours at once — it carries no colour of its own."
          : "One fixed photo, the same for every colour."}
      </p>
      <button
        type="button"
        className={first ? "btn btn-secondary btn-sm" : "btn btn-primary btn-sm"}
        onClick={() =>
          first ? actions.onRemoveAt(first.index) : actions.onAddTemplate(template.name, null)
        }
      >
        {first ? "Remove from listing" : "+ Add"}
      </button>
    </>
  );
}

function TemplateBody({
  template,
  detail,
  inCount,
  swatchTemplate,
  actions,
}: {
  template: TemplateSummary;
  detail: ListingDetail;
  inCount: number;
  swatchTemplate: string | null;
  actions: TemplateActions;
}) {
  if (template.kind !== "colour-matrix") {
    return <FixedTemplateBody template={template} detail={detail} actions={actions} />;
  }
  if (detail.colors.length === 0) {
    return <p className="loc-tmpl__note">Pick colours on Variants first.</p>;
  }
  return (
    <ColourMatrixBody
      template={template.name}
      detail={detail}
      inCount={inCount}
      swatchTemplate={swatchTemplate}
      actions={actions}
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
  const inCount = templateCount(detail, template.name);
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
