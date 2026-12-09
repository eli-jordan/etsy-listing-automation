import { useState } from "react";
import { templatePhotoUrl } from "../api/calibrator";
import { type MockupChoice, mockupArtworkUrl, mockupPreviewUrl } from "../api/mockupPreviews";
import { maskUrl } from "../api/preparation";
import type { Positions } from "../pages/editor/positions/document";
import type { LiveSource } from "../pages/editor/positions/useLiveScene";
import { usePositioning } from "../pages/editor/positions/usePositioning";
import { useIsPhone } from "../phone/usePhone";
import type { TemplateSummary } from "../types";
import { PreviewPane } from "./PreviewPane";
import { TemplateLocator, TemplateRow } from "./TemplateLocator";
import { covered, hasPhoto, namesColour, perColour } from "./templateColours";
import { useTemplates } from "./useProofColour";

export type { MockupChoice };

/**
 * The Listing Images locator and preview pane, picking a mockup (technical
 * design, *Proof mockup*; interactions, *Mockup* and *Proof mockup*). Callers
 * keep the choice and save it; the picker only previews and edits it.
 *
 * - The Customisation tab's proof mockup dialog mounts it in `listing` mode for the listing's
 *   `custom.proof_mockup`, with the colours the listing sells.
 * - The order page's Mockup dialog mounts it in `order` mode with the order's
 *   own `mockup`, the one ordered colour and the listing's `proof_mockup` as
 *   `listingDefault`, and saves through `setOrderMockup`.
 */
interface Props {
  mode: "listing" | "order";
  /** Listing mode: the colours the listing sells. Order mode: only the ordered colour. */
  colours: string[];
  /** The design the previews print, as a workspace path: `orderDesign(receipt,
   * "versions/<id>.png")` for an order, `listingDesign(name, path)` for a sample. */
  design: string;
  /** Listing mode: `null` while the listing has no proof mockup. Order mode: `null`
   * uses `listingDefault`, as an order with no mockup of its own does. */
  value: MockupChoice | null;
  /** A new choice; order mode answers `null` for Reset to listing. */
  onChange: (choice: MockupChoice | null) => void;
  /** Order mode: the listing's proof mockup, the Listing default badge and what Reset
   * to listing returns to. Ignored in listing mode. */
  listingDefault?: MockupChoice | null;
  /** Why nothing may change, shown above a read-only picker: the order page passes it once
   * the buyer approved, the order was cancelled or it is blocked, as the order API refuses. */
  locked?: string | null;
  /** Clicking a template picks it, with no Use button: the Customisation tab's dialog, whose
   * own Use this mockup saves what was picked. */
  selectOnClick?: boolean;
}

interface Shown {
  template: string;
  colour: string | null;
}

export function MockupPicker({
  mode,
  colours,
  design,
  value,
  onChange: change,
  listingDefault,
  locked = null,
  selectOnClick = false,
}: Props) {
  const onChange = (choice: MockupChoice | null) => {
    if (locked === null) change(choice);
  };
  const templates = useTemplates();
  const [query, setQuery] = useState("");
  const [pills, setPills] = useState<string[]>([]);
  const chosen = value ?? (mode === "order" ? (listingDefault ?? null) : null);
  const [open, setOpen] = useState<string | null>(chosen?.template ?? null);
  const [shown, setShown] = useState<Shown | null>(null);
  const showing = shown ?? (chosen === null ? null : { template: chosen.template, colour: null });
  const summary = templates.find((t) => t.name === showing?.template);
  const colour = summary === undefined ? null : shownColour(summary, colours, showing?.colour);
  const isDefault = mode === "order" && (value === null || same(value, listingDefault ?? null));

  function use(template: TemplateSummary) {
    onChange({ template: template.name, position: null });
    setShown({ template: template.name, colour: shownColour(template, colours, colour) });
  }

  const badges = (name: string) => badgeOf(mode, name, chosen, isDefault, listingDefault ?? null);
  return (
    <>
      {locked !== null && (
        <p className="mx-0 mt-0 mb-3 rounded-sm bg-neutral-200 p-3 text-md" role="status">
          {locked}
        </p>
      )}
      <div className="images-tab mockup-picker grid-cols-[300px_minmax(0,1fr)] phone:grid-cols-[minmax(0,1fr)]">
        {/* A disabled fieldset makes every control in it read-only at once. */}
        <fieldset className="contents" disabled={locked !== null}>
          <div className="locator [align-self:start]">
            <div className="locator__head">
              <span className="locator__title">Mockup template</span>
            </div>
            <TemplateLocator
              templates={templates}
              query={query}
              onQuery={setQuery}
              pills={pills}
              onPills={setPills}
              row={(t) => (
                <TemplateRow
                  key={t.name}
                  template={t}
                  open={open === t.name}
                  onToggleOpen={() => {
                    setOpen(open === t.name ? null : t.name);
                    setShown({ template: t.name, colour: shownColour(t, colours, colour) });
                    if (selectOnClick && usable(t, colours) && chosen?.template !== t.name) use(t);
                  }}
                  badge={badges(t.name)}
                  dimmed={covered(t, colours).length === 0}
                >
                  <ChoiceBody
                    template={t}
                    colours={colours}
                    mode={mode}
                    shown={showing?.template === t.name ? colour : null}
                    chosen={chosen?.template === t.name || selectOnClick}
                    onPreview={(c) => setShown({ template: t.name, colour: c })}
                    onUse={() => use(t)}
                  />
                </TemplateRow>
              )}
            />
          </div>
          <div className="images-right phone-landscape:grid phone-landscape:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] phone-landscape:[align-items:start] phone-landscape:[&>.preview-pane]:row-[1/span_2] phone-landscape:[&>.preview-pane]:col-[1] phone-landscape:[&>.preview-pane]:sticky phone-landscape:[&>.preview-pane]:top-(--editor-under-tabs) phone-landscape:[&>.preview-pane]:max-h-[calc(100dvh-var(--editor-under-tabs)-var(--space-2))] phone-landscape:[&>.preview-pane]:overflow-y-auto phone-landscape:[&>.preview-pane]:overscroll-contain phone-landscape:[&>.reel]:row-[1] phone-landscape:[&>.reel]:col-[2] phone-landscape:[&>.app\_\_status]:row-[2] phone-landscape:[&>.app\_\_status]:col-[2]">
            <ChoicePreview
              design={design}
              summary={summary}
              colour={colour}
              choice={chosen?.template === summary?.name ? chosen : null}
              onChange={onChange}
              use={
                selectOnClick || summary === undefined || covered(summary, colours).length === 0
                  ? null
                  : () => use(summary)
              }
              mode={mode}
              resetToListing={
                mode === "order" && !isDefault && locked === null ? () => onChange(null) : null
              }
            />
          </div>
        </fieldset>
      </div>
    </>
  );
}

/** A template a buyer's colour can be shown on: not one photo of several colours, and with a
 * photo in at least one of `colours`. */
function usable(t: TemplateSummary, colours: readonly string[]): boolean {
  return t.kind !== "multiple" && covered(t, colours).length > 0;
}

function same(a: MockupChoice, b: MockupChoice | null): boolean {
  return (
    b !== null &&
    a.template === b.template &&
    JSON.stringify(a.position ?? null) === JSON.stringify(b.position ?? null)
  );
}

function badgeOf(
  mode: Props["mode"],
  name: string,
  chosen: MockupChoice | null,
  isDefault: boolean,
  listingDefault: MockupChoice | null,
): string | null {
  if (mode === "listing") return chosen?.template === name ? "Proof default" : null;
  if (chosen?.template === name) return isDefault ? "Listing default" : "This order";
  return listingDefault?.template === name ? "Listing default" : null;
}

/** The colour to preview `t` in: `wanted` if it has that photo, else the first it has. */
function shownColour(
  t: TemplateSummary,
  colours: readonly string[],
  wanted: string | null | undefined,
): string | null {
  if (!perColour(t)) return null;
  if (wanted != null && hasPhoto(t, wanted)) return wanted;
  // A template with none of `colours` still previews, on a photo of its own.
  return covered(t, colours)[0] ?? t.photos.find((p) => p.colour != null)?.colour ?? null;
}

function listed(words: readonly string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

function ChoiceBody({
  template,
  colours,
  mode,
  shown,
  chosen,
  onPreview,
  onUse,
}: {
  template: TemplateSummary;
  colours: string[];
  mode: Props["mode"];
  shown: string | null;
  chosen: boolean;
  onPreview: (colour: string) => void;
  onUse: () => void;
}) {
  if (template.kind === "multiple") {
    return (
      <p className="loc-tmpl__note">
        {`${fixedNote(template)} It can't show the colour a buyer ordered.`}
      </p>
    );
  }
  const has = covered(template, colours);
  if (has.length === 0) {
    const photos = template.photos.flatMap((p) => (p.colour == null ? [] : [p.colour]));
    const wanted = colours.length === 1 ? colours[0] : "this listing's colours";
    return (
      <p className="loc-tmpl__note">{`Photos in ${listed(photos)} only, none in ${wanted}.`}</p>
    );
  }
  const missing = colours.filter((c) => !has.includes(c));
  return (
    <>
      {perColour(template) ? (
        <ColourChips template={template} colours={colours} shown={shown} onPreview={onPreview} />
      ) : (
        <p className="loc-tmpl__note">{fixedNote(template)}</p>
      )}
      {missing.length > 0 && (
        <p className="loc-tmpl__note">
          {`No photo for ${listed(missing)}. Orders in ${missing.length === 1 ? "that colour" : "those colours"} fall back to the next template that has one.`}
        </p>
      )}
      {!chosen && <UseButton mode={mode} onUse={onUse} />}
    </>
  );
}

/** As the Images tab words a template with no per-colour photos. */
function fixedNote(template: TemplateSummary): string {
  return template.kind === "multiple"
    ? "One photo showing several colours at once — it carries no colour of its own."
    : "One fixed photo, the same for every colour.";
}

function ColourChips({
  template,
  colours,
  shown,
  onPreview,
}: {
  template: TemplateSummary;
  colours: string[];
  shown: string | null;
  onPreview: (colour: string) => void;
}) {
  return (
    <div className="cchips phone:[&_.cchip]:min-h-[36px] phone:[&_.cchip]:px-[12px] phone:[&_.cchip]:text-md">
      {colours.map((c) => {
        const photo = hasPhoto(template, c);
        return (
          <button
            key={c}
            type="button"
            className={chipClass(photo, c === shown)}
            disabled={!photo}
            aria-pressed={c === shown}
            title={photo ? `Preview on ${c}` : `No ${c} photo`}
            onClick={() => onPreview(c)}
          >
            {c}
          </button>
        );
      })}
    </div>
  );
}

function chipClass(photo: boolean, on: boolean): string {
  if (!photo) return "cchip cursor-not-allowed line-through opacity-[0.45]";
  return on ? "cchip cchip--in" : "cchip";
}

function UseButton({ mode, onUse }: { mode: Props["mode"]; onUse: () => void }) {
  return (
    <button type="button" className="btn-like btn-like--primary btn-sm" onClick={onUse}>
      {mode === "order" ? "Use for this order" : "Use as proof mockup"}
    </button>
  );
}

function ChoicePreview({
  design,
  summary,
  colour,
  choice,
  onChange,
  use,
  mode,
  resetToListing,
}: {
  design: string;
  summary: TemplateSummary | undefined;
  colour: string | null;
  /** The choice when the shown template is the chosen one, so its position applies. */
  choice: MockupChoice | null;
  onChange: (choice: MockupChoice) => void;
  use: (() => void) | null;
  mode: Props["mode"];
  resetToListing: (() => void) | null;
}) {
  const phone = useIsPhone();
  const name = summary?.name ?? null;
  const positions: Positions | null =
    choice?.position == null ? null : { [choice.template]: choice.position };
  const picture =
    name === null ? "" : mockupPreviewUrl(design, name, colour, choice?.position ?? null);
  const positioning = usePositioning({
    positions,
    appliesTo: () => null,
    template: choice === null ? null : name,
    pane: `${name ?? ""}/${colour ?? ""}`,
    summary,
    savedComposite: picture,
    saved: positions,
    onPositions: (next) => {
      if (name !== null) onChange({ template: name, position: next?.[name] ?? null });
    },
    onFlush: undefined,
  });
  const view =
    name === null
      ? null
      : {
          kind: "image" as const,
          picture,
          title: colour === null ? name : `${name} · ${colour}`,
          path: photoFile(summary, colour),
          notes: [],
        };
  return (
    <PreviewPane
      view={view}
      positioning={positioning}
      source={name === null ? null : liveSource(design, name, colour)}
      opener={{ title: "", onOpen: () => undefined }}
      emptyText="Choose a template on the left"
      phone={phone}
      adjustScreen={false}
      actions={
        <>
          {resetToListing !== null && (
            <button
              type="button"
              className="cursor-pointer whitespace-nowrap p-0 font-[inherit] text-md leading-[inherit] text-accent-700 underline underline-offset-[3px] [background:none] [border:0] [font-weight:inherit] hover:text-text focus-visible:rounded-[2px] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-2"
              onClick={resetToListing}
            >
              Reset to listing
            </button>
          )}
          {choice === null && use !== null && <UseButton mode={mode} onUse={use} />}
        </>
      }
    />
  );
}

function photoFile(summary: TemplateSummary | undefined, colour: string | null): string {
  const photo = summary?.photos.find(
    (p) => colour === null || (p.colour != null && namesColour(p.colour, colour)),
  );
  return photo?.file ?? "";
}

function liveSource(design: string, template: string, colour: string | null): LiveSource {
  return {
    photo: templatePhotoUrl(template, colour),
    artwork: () => mockupArtworkUrl(design),
    mask: (placement) => maskUrl(template, placement),
  };
}
