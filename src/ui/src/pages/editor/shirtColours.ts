import { useMemo } from "react";
import { client, dataOf } from "../../api/client";
import { garmentProfilesQuery, templatesQuery } from "../../api/queries";
import { keepWhile, useData } from "../../shell/query";
import type { GarmentProfileSummary, TemplateSummary } from "../../types";
import type { Tone } from "./artwork";

/* Shirt colours: the one module that reads a garment's colours, from its garment profile and
   its preview template's photo. The Variants tab, the phone's section rows, its Design strip
   and its image pages all ask it, so a colour's swatch follows one rule everywhere. */

const NO_PROFILES: GarmentProfileSummary[] = [];
const NO_TEMPLATES: TemplateSummary[] = [];
const NO_TONES: Record<string, Tone> = {};
const NO_SWATCHES: Record<string, string> = {};

export interface ShirtColours {
  /** Every garment profile, for a picker. */
  profiles: readonly GarmentProfileSummary[];
  /** The listing's garment profile; `undefined` while it loads or when it has none. */
  profile: GarmentProfileSummary | undefined;
  /** The colour-matrix template whose photo shows the garment's colours, if it has one. */
  template: string | null;
  /** Every colour the listing can show: its garment's and its own, in name order. The same
   * array until the profile or the colours change. */
  colourNames: readonly string[];
  /** Each of the garment's colours' shade. */
  tones: Readonly<Record<string, Tone>>;
  /** Each colour's swatch hex: the garment profile's dye where it gives one, else sampled from
   * the preview template's photo; none while a sample loads or when the template can't say. */
  swatches: Readonly<Record<string, string>>;
  /** What failed to load, if anything did. */
  failed: "garment profiles" | "templates" | null;
}

/** The colours of a listing on garment profile `garmentProfile` selling `colours`. */
export function useShirtColours(garmentProfile: string, colours: readonly string[]): ShirtColours {
  const profilesRead = useData(garmentProfilesQuery);
  const templatesRead = useData(templatesQuery);
  const profiles = profilesRead.data ?? NO_PROFILES;
  const profile = profiles.find((p) => p.name === garmentProfile);
  const template = previewTemplate(profile, templatesRead.data ?? NO_TEMPLATES);
  const colourNames = useMemo(
    () => Array.from(new Set([...(profile ? Object.keys(profile.colors) : []), ...colours])).sort(),
    [profile, colours],
  );
  const swatches = useSwatches(template, colourNames, profile?.color_hex ?? NO_SWATCHES);
  return {
    profiles,
    profile,
    template,
    colourNames,
    tones: profile?.colors ?? NO_TONES,
    swatches,
    failed: failedList(profilesRead.error, templatesRead.error),
  };
}

function failedList(profiles: Error | null, templates: Error | null): ShirtColours["failed"] {
  if (profiles) return "garment profiles";
  if (templates) return "templates";
  return null;
}

/** The profile's preview template, when that is a colour matrix. */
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

/** The dyes, with every colour that has none sampled from `template`'s photo. */
function useSwatches(
  template: string | null,
  colourNames: readonly string[],
  dyes: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const unsampled = useMemo(
    () => colourNames.filter((colour) => dyes[colour] === undefined),
    [colourNames, dyes],
  );
  const sampled =
    useData({
      queryKey: ["swatches", template, unsampled],
      queryFn: () =>
        dataOf(
          client.GET("/api/templates/{name}/swatches", {
            params: {
              path: { name: template ?? "" },
              query: { colours: unsampled.join(",") },
            },
          }),
        ).catch(() => NO_SWATCHES),
      enabled: template !== null && unsampled.length > 0,
      placeholderData: keepWhile(["swatches", template]),
    }).data ?? NO_SWATCHES;
  return useMemo(() => ({ ...sampled, ...dyes }), [sampled, dyes]);
}

/** Perceived brightness, 0 to 255; a cloth that isn't a hex counts as mid-grey. */
function luminance(cloth: string | undefined): number {
  const hex = /^#([0-9a-f]{6})$/i.exec(cloth ?? "")?.[1];
  if (hex === undefined) return 128;
  const n = Number.parseInt(hex, 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

/** The colour to show a shade's design on: its lightest light colour or its darkest dark one,
 * the hardest case for the design to read on (spec R6). `null` when the shade has none. */
export function shirtFor(
  tone: Tone,
  colours: readonly string[],
  swatches: Readonly<Record<string, string>>,
): string | null {
  const sorted = [...colours].sort((a, b) => luminance(swatches[a]) - luminance(swatches[b]));
  return (tone === "light" ? sorted[sorted.length - 1] : sorted[0]) ?? null;
}
