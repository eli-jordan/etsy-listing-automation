import { useMemo, useState } from "react";
import { client, dataOf } from "../../api/client";
import { listingDesignThumbnailUrl } from "../../api/listings";
import {
  designLibraryQuery,
  garmentProfilesQuery,
  NO_DESIGNS,
  templatesQuery,
} from "../../api/queries";
import { usePreloadedPictures } from "../../hooks/usePreloadedPictures";
import { keepWhile, useData } from "../../shell/query";
import { type Artwork, refName, sceneSource, templatePicture } from "../../media";
import type { DesignMap, GarmentProfileSummary, ListingDetail, TemplateSummary } from "../../types";
import { ArtworkPicker } from "./ArtworkPicker";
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

function previewTemplate(
  profile: GarmentProfileSummary | undefined,
  templates: TemplateSummary[],
): string | null {
  const name = profile?.preview_template;
  if (!name) return null;
  const known = templates.find((t) => t.name === name);
  if (known !== undefined && known.kind !== "colour-matrix") return null;
  return name;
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
  const status =
    edited ??
    ((profilesRead.error && "failed to load garment profiles") ||
      (templatesRead.error && "failed to load templates") ||
      "");
  const [picking, setPicking] = useState<string | null>(null);
  const [losing, setLosing] = useState<{ images: string[]; apply: () => void } | null>(null);
  const phone = useIsPhone();

  const profile = profiles.find((p) => p.name === detail.garment_profile);
  const colourNames = useMemo(
    () =>
      Array.from(
        new Set([...(profile ? Object.keys(profile.colors) : []), ...detail.colors]),
      ).sort(),
    [profile, detail.colors],
  );

  const shown =
    previewed !== null && colourNames.includes(previewed)
      ? previewed
      : (detail.colors[0] ?? colourNames[0] ?? null);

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

  const swatches =
    useData({
      queryKey: ["swatches", template, colourNames],
      queryFn: () =>
        dataOf(
          client.GET("/api/templates/{name}/swatches", {
            params: {
              path: { name: template ?? "" },
              query: { colours: colourNames.join(",") },
            },
          }),
        ).catch(() => NO_SWATCHES),
      enabled: template !== null && colourNames.length > 0,
      placeholderData: keepWhile(["swatches", template]),
    }).data ?? NO_SWATCHES;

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
    const colours = chosen === undefined ? [] : Object.keys(chosen.colors).sort();
    confirmLosing(colours, () => {
      setStatus(lostMediaStatus(mediaLostBy(detail, colours)));
      onUpdate(selectGarmentProfile(detail, name, colours));
    });
  }

  function onlyShade(shade: "dark" | "light") {
    if (!profile) return;
    setColours(colourNames.filter((colour) => profile.colors[colour] === shade));
  }

  const hasShades = profile !== undefined && Object.keys(profile.colors).length > 0;
  const printsOwnArtwork = ownArtwork && perOrder === undefined;
  const ownable = printsOwnArtwork && canHaveOwnDesign(detail.design);

  return (
    <div className="layout--variants phone:grid-cols-[minmax(0,1fr)] phone:gap-3 phone-landscape:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] phone-landscape:[align-items:start]">
      <fieldset className="phone-landscape:row-[1] phone-landscape:col-[2]">
        <legend>Variants</legend>

        <div className="field">
          <label htmlFor="variants-garment">Garment profile</label>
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

        {profile && (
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
        )}

        <div className="field">
          <div className="flex items-baseline justify-between mb-[4px]">
            <label style={{ margin: 0 }}>Colours</label>
            <span className="text-xs text-ink-soft">
              {detail.colors.length} of {colourNames.length} included
            </span>
          </div>

          {hasShades && (
            <div className="shade-picker phone:[&_.btn]:min-h-[36px]">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onlyShade("dark")}
              >
                Dark
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onlyShade("light")}
              >
                Light
              </button>
              <span className="text-xs text-ink-faint">only these shades</span>
            </div>
          )}

          {colourNames.map((colour) => {
            const enabled = detail.colors.includes(colour);
            const classification = profile?.colors[colour];
            const file = resolvedFile(detail.design, colour, tones);
            const own = (detail.design[colour] ?? null) !== null;
            const rowClass = [
              "color-row phone:min-h-[46px] phone:py-[4px]",
              colour === shown ? "color-row--selected" : "",
              enabled ? "" : "color-row--off",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <div key={colour} className={rowClass}>
                <button
                  type="button"
                  className="flex-1 min-w-0 flex items-center justify-start gap-[6px] p-0 [border:none] bg-transparent [font:inherit] text-inherit text-left cursor-pointer phone:self-stretch"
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
                      "color-row__chip phone:size-[34px]",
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
                {classification ? (
                  <span
                    className={classification === "dark" ? "tag tag-neutral" : "tag tag-accent"}
                  >
                    {classification}
                  </span>
                ) : (
                  profile !== undefined && <span className="tag tag-dirty">no tone</span>
                )}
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

      <div className="variants-preview phone:contents phone-landscape:flex phone-landscape:row-[1] phone-landscape:col-[1] phone-landscape:sticky phone-landscape:top-(--editor-under-tabs) phone-landscape:max-h-[calc(100dvh-var(--editor-under-tabs)-var(--space-2))] phone-landscape:overflow-y-auto phone-landscape:overscroll-contain">
        <div className="preview-stage preview-stage--large phone:sticky phone:top-(--editor-under-tabs) phone:z-5 phone:-order-1 phone:h-[190px] phone:min-h-0 phone:p-[4px] phone:[&_img]:max-w-full phone:[&_img]:max-h-full! phone:[&_img]:object-contain phone-landscape:static phone-landscape:flex-[0_1_auto] phone-landscape:h-[320px] phone-landscape:min-h-[140px]">
          <Stage
            listing={detail.name}
            template={template}
            colour={shown}
            scene={scene}
            perOrder={perOrder}
          />
        </div>
        {printsOwnArtwork && shown !== null && profile !== undefined && (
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
        )}
        <p className="variants-preview__hint phone:-order-1 phone:-mt-2 phone-landscape:hidden">
          {phone
            ? "Tap a colour to preview it — helps judge whether it suits the design."
            : "Click a colour to preview it — helps judge whether it suits the design."}
        </p>
        <p role="status" className="app__status phone-landscape:empty:hidden">
          {status}
        </p>
      </div>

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
    </div>
  );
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

/** Preloads enabled colours first (omitting the active colour, which `<img>` fetches itself),
 * and skips disabled colours on phones to avoid saturating mobile bandwidth. */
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
  const ordered = phone
    ? colourNames.filter((colour) => enabled.has(colour))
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
      <span className="preview-stage__tag">Sample · {sample.label}</span>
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

const NO_SWATCHES: Record<string, string> = {};
const NO_PROFILES: GarmentProfileSummary[] = [];
const NO_TEMPLATES: TemplateSummary[] = [];
