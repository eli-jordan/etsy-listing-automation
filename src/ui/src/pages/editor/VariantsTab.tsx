import { useId, useMemo, useState } from "react";
import { listingDesignThumbnailUrl } from "../../api/listings";
import {
  designLibraryQuery,
  garmentProfilesQuery,
  NO_DESIGNS,
  templatesQuery,
} from "../../api/queries";
import { usePreloadedPictures } from "../../hooks/usePreloadedPictures";
import { useData } from "../../shell/query";
import { type Artwork, refName, sceneSource, templatePicture } from "../../media";
import type { DesignMap, GarmentProfileSummary, ListingDetail, TemplateSummary } from "../../types";
import { ArtworkPicker } from "./ArtworkPicker";
import { colourNamesOf, previewTemplate, useSwatches } from "./swatches";
import {
  automatic,
  canHaveOwnDesign,
  cap,
  clothFor,
  isLinked,
  listNames,
  pickForColour,
  resolve,
  toneLabel,
  type Tone,
} from "./artwork";
import {
  coloursKeptOn,
  layeredImagesLostBy,
  mediaLostBy,
  selectColours,
  selectGarmentProfile,
} from "./colourSelection";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PrintsCard } from "./PrintsCard";
import { useIsPhone } from "../../phone/usePhone";
import { printAreaUrl } from "../../api/mockupPreviews";
import type { Sample } from "../../api/samples";
import { newestProof, sampleMockupUrl } from "./perOrder";
import { Switch } from "../../components/ui/Switch";
import { Chip } from "../../components/ui/Chip";
import { ColourSlideshow } from "./ColourSlideshow";

/** A listing that designs per order: the stage prints its newest sample proof, or a
 * placeholder until the Customisation tab has made one. */
export interface PerOrderPreview {
  /** `null` until they load. */
  samples: readonly Sample[] | null;
}

interface Props {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  previewed: string | null;
  onPreview: (colour: string) => void;
  onChooseSlot?: (tone: Tone) => void;
  artwork?: Artwork | null;
  perOrder?: PerOrderPreview;
}

export function VariantsTab({
  detail,
  onUpdate,
  previewed,
  onPreview,
  onChooseSlot = () => undefined,
  artwork,
  perOrder,
}: Props) {
  const profilesRead = useData(garmentProfilesQuery);
  const templatesRead = useData(templatesQuery);
  const profiles = profilesRead.data ?? NO_PROFILES;
  const templates = templatesRead.data ?? NO_TEMPLATES;
  const library = useData(designLibraryQuery).data ?? NO_DESIGNS;
  // An edit's own note replaces a failed load's.
  const [edited, setStatus] = useState<string | null>(null);
  const status = edited ?? loadFailure(profilesRead.error, templatesRead.error);
  const [picking, setPicking] = useState<string | null>(null);
  const [losing, setLosing] = useState<{ images: string[]; apply: () => void } | null>(null);
  const phone = useIsPhone();

  const profile = profiles.find((p) => p.name === detail.garment_profile);
  const colourNames = useMemo(
    () => colourNamesOf(profile, detail.colors),
    [profile, detail.colors],
  );

  const shown = shownColour(previewed, colourNames, detail.colors);

  const template = previewTemplate(profile, templates);
  const ownArtwork = artwork === undefined;
  const scene = ownArtwork ? sceneSource(detail.name, detail.design_content_hash) : artwork;
  const tones: Record<string, Tone> = profile?.colors ?? {};

  usePreloadedPictures(
    variantPreloadUrls(
      template,
      perOrder !== undefined,
      colourNames,
      detail.colors,
      shown,
      phone,
      scene,
    ),
  );

  const swatches = useSwatches(template, colourNames, profile?.color_hex);

  /** Reports what else the edit took with it: a bulk switch can drop a reel
   * somebody spent a while building, on a different tab. */
  function setColours(next: string[]) {
    confirmLosing(next, () => {
      setStatus(lostMediaStatus(mediaLostBy(detail, next)));
      onUpdate(selectColours(detail, next));
    });
  }

  /** Images with layers go with their colour, layer files and all: the seller says so first. */
  function confirmLosing(next: string[], apply: () => void) {
    const images = layeredImagesLostBy(detail, next);
    if (images.length === 0) apply();
    else setLosing({ images, apply });
  }

  function pickOwn(colour: string, ref: string) {
    onUpdate({ design: pickForColour(detail.design, colour, ref) });
    setPicking(null);
    onPreview(colour);
  }

  function toggleColour(colour: string, enabled: boolean) {
    setColours(enabled ? [...detail.colors, colour] : detail.colors.filter((c) => c !== colour));
  }

  function pickProfile(name: string) {
    const chosen = profiles.find((p) => p.name === name);
    const offered = chosen === undefined ? [] : Object.keys(chosen.colors);
    const colours = coloursKeptOn(detail, offered);
    confirmLosing(colours, () => {
      setStatus(lostMediaStatus(mediaLostBy(detail, colours)));
      onUpdate(selectGarmentProfile(detail, name, offered));
    });
  }

  function onlyShade(shade: Tone) {
    if (!profile) return;
    setColours(colourNames.filter((colour) => profile.colors[colour] === shade));
  }

  const hasShades = profile !== undefined && Object.keys(profile.colors).length > 0;
  const printsOwnArtwork = ownArtwork && perOrder === undefined;
  const ownable = printsOwnArtwork && canHaveOwnDesign(detail.design);

  const garmentField = (
    <div className="field">
      <label htmlFor="variants-garment">{phone ? "Shirt" : "Garment profile"}</label>
      <select
        id="variants-garment"
        value={detail.garment_profile}
        onChange={(event) => pickProfile(event.target.value)}
      >
        {!profile && (
          <option value={detail.garment_profile}>
            {detail.garment_profile || "Select a garment profile…"}
          </option>
        )}
        {profiles.map((p) => (
          <option key={p.name} value={p.name}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
  const sizesField = profile && (
    <div className="field">
      <label>Sizes</label>
      <div className="flex flex-wrap gap-[5px]">
        {profile.sizes.map((size) => (
          <span
            key={size}
            className="text-2xs py-[2px] px-[9px] rounded-pill border border-divider text-ink-muted"
          >
            {size}
          </span>
        ))}
      </div>
    </div>
  );
  const coloursHead = (
    <div className="flex items-baseline justify-between mb-[4px]">
      <label style={{ margin: 0 }}>Colours</label>
      <span className="text-xs text-ink-soft">
        {detail.colors.length} of {colourNames.length} included
      </span>
    </div>
  );
  const shadePicker = hasShades && (
    <div className="shade-picker phone:[&_.btn]:min-h-[36px]">
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onlyShade("dark")}>
        Dark
      </button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onlyShade("light")}>
        Light
      </button>
      <span className="text-xs text-ink-faint">only these shades</span>
    </div>
  );
  const stage = (
    <Stage
      listing={detail.name}
      template={template}
      colour={shown}
      scene={scene}
      perOrder={perOrder}
    />
  );
  const printsCard = printsOwnArtwork && shown !== null && profile !== undefined && (
    <PrintsCard
      colour={shown}
      enabled={detail.colors.includes(shown)}
      design={detail.design}
      profile={detail.garment_profile}
      tones={tones}
      swatch={swatches[shown]}
      onChooseSlot={onChooseSlot}
      onPickColour={() => setPicking(shown)}
      onUseAutomatic={() => onUpdate({ design: automatic(detail.design, shown) })}
    />
  );
  const statusLine = (
    <p role="status" className="app__status">
      {status}
    </p>
  );
  const dialogs = (
    <>
      {picking !== null && (
        <ArtworkPicker
          title={`Design for ${cap(picking)}`}
          hint={ownDesignHint(detail.design, picking, detail.colors, tones)}
          cloth={clothFor(picking, swatches[picking], detail.design, tones)}
          current={resolvedFile(detail.design, picking, tones)}
          library={library}
          onPick={(ref) => pickOwn(picking, ref)}
          onClose={() => setPicking(null)}
        />
      )}
      {losing !== null && <LosingLayersDialog losing={losing} onDone={() => setLosing(null)} />}
    </>
  );

  if (phone) {
    // Spec R7, as the seller's review of the prototype laid it out: the colour slideshow at
    // the top replaces the colour rows and the sticky stage, then the shirt, its sizes and
    // the shade buttons as phone rows (interactions, *Variants*).
    return (
      <div className="flex flex-col gap-3 phone-landscape:grid phone-landscape:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] phone-landscape:[align-items:start]">
        {shown !== null && (
          <ColourSlideshow
            colours={colourNames}
            enabled={detail.colors}
            tones={tones}
            shown={shown}
            swatches={swatches}
            onShow={onPreview}
            onToggle={toggleColour}
            picture={stage}
            tag={<SlideTags detail={detail} colour={shown} profile={profile} />}
          >
            {/* The desktop's hint to switch on a colour not sold: the line over the rail already
                says it, and the rail is the switch. */}
            {detail.colors.includes(shown) && printsCard}
          </ColourSlideshow>
        )}
        <div className="flex flex-col gap-3">
          {garmentField}
          {profile && <PhoneSizes sizes={profile.sizes} />}
          {hasShades && <OneShade onPick={onlyShade} />}
          {statusLine}
        </div>
        {dialogs}
      </div>
    );
  }

  return (
    <div className="layout--variants">
      <fieldset>
        <legend>Variants</legend>

        {garmentField}

        {sizesField}

        <div className="field">
          {coloursHead}

          {shadePicker}

          {colourNames.map((colour) => {
            const enabled = detail.colors.includes(colour);
            const classification = profile?.colors[colour];
            const file = resolvedFile(detail.design, colour, tones);
            const own = (detail.design[colour] ?? null) !== null;
            const rowClass = [
              "color-row",
              colour === shown ? "color-row--selected" : "",
              enabled ? "" : "color-row--off",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <div key={colour} className={rowClass}>
                <button
                  type="button"
                  className="flex-1 min-w-0 flex items-center justify-start gap-[6px] p-0 [border:none] bg-transparent [font:inherit] text-inherit text-left cursor-pointer"
                  aria-label={`Preview ${colour}`}
                  onClick={() => onPreview(colour)}
                >
                  {swatches[colour] && (
                    <span
                      className="color-row__swatch"
                      style={{ background: swatches[colour] }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="color-row__name">{colour}</span>
                  {own && enabled && (
                    <span className="tag tag-accent-2 color-row__own">own design</span>
                  )}
                </button>
                {enabled && ownable && profile !== undefined && (
                  <button
                    type="button"
                    className={[
                      "color-row__chip",
                      own ? "color-row__chip--own" : "",
                      file === null ? "color-row__chip--empty" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    style={
                      file !== null
                        ? { background: clothFor(colour, swatches[colour], detail.design, tones) }
                        : undefined
                    }
                    aria-label={`Select different design for ${cap(colour)}`}
                    title="Select different design"
                    onClick={() => {
                      onPreview(colour);
                      setPicking(colour);
                    }}
                  >
                    {file !== null && <img src={listingDesignThumbnailUrl(refName(file))} alt="" />}
                  </button>
                )}
                <ToneTag tone={classification} profiled={profile !== undefined} />
                <Switch
                  checked={enabled}
                  onChange={(next) => toggleColour(colour, next)}
                  label={colour}
                />
              </div>
            );
          })}
        </div>
      </fieldset>

      <div className="variants-preview">
        <div className="preview-stage preview-stage--large">{stage}</div>
        {printsCard}
        <p className="variants-preview__hint">
          Click a colour to preview it — helps judge whether it suits the design.
        </p>
        {statusLine}
      </div>

      {dialogs}
    </div>
  );
}

function loadFailure(profiles: unknown, templates: unknown): string {
  if (profiles) return "failed to load garment profiles";
  if (templates) return "failed to load templates";
  return "";
}

/** The previewed colour while the garment has it, else the listing's first. */
function shownColour(
  previewed: string | null,
  colourNames: readonly string[],
  enabled: readonly string[],
): string | null {
  if (previewed !== null && colourNames.includes(previewed)) return previewed;
  return enabled[0] ?? colourNames[0] ?? null;
}

/** The shown slide's tags: its own design, as a desktop row tags it, and its tone. */
function SlideTags({
  detail,
  colour,
  profile,
}: {
  detail: ListingDetail;
  colour: string;
  profile: GarmentProfileSummary | undefined;
}) {
  const own = (detail.design[colour] ?? null) !== null && detail.colors.includes(colour);
  return (
    <>
      {own && <span className="tag tag-accent-2">own design</span>}
      <ToneTag tone={profile?.colors[colour]} profiled={profile !== undefined} />
    </>
  );
}

/** A phone's sizes, as chips: the garment sells every one, so they only say which. */
function PhoneSizes({ sizes }: { sizes: readonly string[] }) {
  const id = useId();
  return (
    <div className="field">
      <label id={id}>Sizes</label>
      <div role="group" aria-labelledby={id} className="chips">
        {sizes.map((size) => (
          <Chip key={size}>{size}</Chip>
        ))}
      </div>
    </div>
  );
}

/** A phone's Dark and Light bulk buttons, worded apart from the slideshow's filter: they put
 * one shade on sale and take the other off, where the filter only shows. */
function OneShade({ onPick }: { onPick: (shade: Tone) => void }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="field">
      <label id={id}>Sell one shade</label>
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary flex-1" onClick={() => onPick("dark")}>
          All dark
        </button>
        <button type="button" className="btn btn-secondary flex-1" onClick={() => onPick("light")}>
          All light
        </button>
      </div>
      <p className="hint">Puts every colour of that shade on sale and takes the rest off.</p>
    </div>
  );
}

/** A colour's light or dark tag, or a warning that its garment profile gives it no tone. */
function ToneTag({ tone, profiled }: { tone: Tone | undefined; profiled: boolean }) {
  if (tone) {
    return <span className={tone === "dark" ? "tag tag-neutral" : "tag tag-accent"}>{tone}</span>;
  }
  return profiled ? <span className="tag tag-dirty">no tone</span> : null;
}

function Stage({
  listing,
  template,
  colour,
  scene,
  perOrder,
}: {
  listing: string;
  template: string | null;
  colour: string | null;
  scene: Artwork | null;
  perOrder: PerOrderPreview | undefined;
}) {
  if (template === null || colour === null) {
    return (
      <div className="image-placeholder">
        <span>Set preview_template on the garment profile to a colour-matrix mockup.</span>
      </div>
    );
  }
  if (perOrder !== undefined) {
    return (
      <PerOrderStage listing={listing} preview={perOrder} template={template} colour={colour} />
    );
  }
  return (
    <img
      src={templatePicture(template, colour, scene, "editor")}
      alt={`${colour} on ${template}`}
      decoding="async"
    />
  );
}

/** Preloads enabled colours first (omitting the active colour, which `<img>` fetches itself).
 * A phone shows one slide at a time, so it fetches only the slides either side of the shown
 * one, sparing mobile data. */
function variantPreloadUrls(
  template: string | null,
  isPerOrder: boolean,
  colourNames: readonly string[],
  enabledColours: readonly string[],
  shown: string | null,
  phone: boolean,
  scene: Artwork | null,
): string[] {
  if (template === null || isPerOrder) return [];
  const enabled = new Set(enabledColours);
  const at = shown === null ? -1 : colourNames.indexOf(shown);
  const ordered = phone
    ? [colourNames[at - 1], colourNames[at + 1]].filter((colour) => colour !== undefined)
    : [
        ...colourNames.filter((colour) => enabled.has(colour)),
        ...colourNames.filter((colour) => !enabled.has(colour)),
      ];
  return ordered
    .filter((colour) => colour !== shown)
    .map((colour) => templatePicture(template, colour, scene, "editor"));
}

/** The newest sample proof on `colour`, or, before any proof, where each order prints. */
function PerOrderStage({
  listing,
  preview,
  template,
  colour,
}: {
  listing: string;
  preview: PerOrderPreview;
  template: string;
  colour: string;
}) {
  if (preview.samples === null) return null;
  const shown = newestProof(preview.samples);
  if (shown === null) {
    return (
      <img
        src={printAreaUrl(template, colour)}
        alt={`${colour} on ${template}, where each order’s design prints`}
      />
    );
  }
  const { sample, proof } = shown;
  return (
    <>
      <img
        src={sampleMockupUrl(listing, sample, proof, template, colour)}
        alt={`${colour} on ${template}, printing the ${sample.label} sample`}
      />
      <span className="preview-stage__tag phone:glass phone:absolute phone:top-2 phone:left-2 phone:max-w-[calc(100%-16px)] phone:truncate phone:rounded-pill phone:px-[10px] phone:py-[3px] phone:text-sm">
        Sample · {sample.label}
      </span>
    </>
  );
}

function resolvedFile(
  design: DesignMap,
  colour: string,
  tones: Readonly<Record<string, Tone>>,
): string | null {
  const resolution = resolve(design, colour, tones);
  return resolution.kind === "resolved" ? resolution.ref : null;
}

function ownDesignHint(
  design: DesignMap,
  colour: string,
  enabled: readonly string[],
  tones: Readonly<Record<string, Tone>>,
): string {
  const linked = isLinked(design);
  const tone = tones[colour];
  const siblings = enabled.filter(
    (c) => c !== colour && (design[c] ?? null) === null && (linked || tones[c] === tone),
  );
  const only = `Only ${cap(colour)} changes.`;
  if (siblings.length === 0) return only;
  const toneDesign = tone === undefined ? "their design" : `the design for ${toneLabel(tone)}`;
  const what = linked ? "the design for all shirts" : toneDesign;
  return `${only} ${listNames(siblings)} keep${siblings.length === 1 ? "s" : ""} ${what}.`;
}

/** Asks before a colour change deletes images the seller drew layers on. */
function LosingLayersDialog({
  losing,
  onDone,
}: {
  losing: { images: string[]; apply: () => void };
  onDone: () => void;
}) {
  const { images } = losing;
  const one = images.length === 1;
  return (
    <ConfirmDialog
      title={one ? "Remove an image with layers?" : `Remove ${images.length} images with layers?`}
      confirmLabel={one ? "Remove image" : "Remove images"}
      danger
      onConfirm={() => {
        losing.apply();
        onDone();
      }}
      onCancel={onDone}
    >
      <p>
        {`The colour change removes ${one ? "this image" : "these images"} from the gallery and deletes ${one ? "its" : "their"} layers: ${images.join(", ")}. To keep a design that shows no colour, rebuild it on a canvas image first.`}
      </p>
    </ConfirmDialog>
  );
}

function lostMediaStatus(lost: number): string {
  if (lost === 0) return "";
  return `Removed ${lost} listing ${lost === 1 ? "image" : "images"} for colours no longer sold.`;
}

const NO_PROFILES: GarmentProfileSummary[] = [];
const NO_TEMPLATES: TemplateSummary[] = [];
