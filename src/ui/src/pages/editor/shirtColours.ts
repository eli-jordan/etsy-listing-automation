import { garmentProfilesQuery, templatesQuery } from "../../api/queries";
import { useData } from "../../shell/query";
import type { GarmentProfileSummary, TemplateSummary } from "../../types";
import type { Tone } from "./artwork";
import { colourNamesOf, previewTemplate, useSwatches } from "./swatches";

/* A garment's colours as shirts: which shade each is and what colour its cloth is, from the
   garment profile and the swatches the Variants tab reads (`swatches.ts`). */

const NO_PROFILES: GarmentProfileSummary[] = [];
const NO_TEMPLATES: TemplateSummary[] = [];
const NO_TONES: Record<string, Tone> = {};

/** The garment profile's shades and its colours' swatches, for a listing selling `colours`. */
export function useShirtColours(
  garmentProfile: string,
  colours: readonly string[],
): { tones: Readonly<Record<string, Tone>>; swatches: Readonly<Record<string, string>> } {
  const profiles = useData(garmentProfilesQuery).data ?? NO_PROFILES;
  const templates = useData(templatesQuery).data ?? NO_TEMPLATES;
  const profile = profiles.find((p) => p.name === garmentProfile);
  const swatches = useSwatches(
    previewTemplate(profile, templates),
    colourNamesOf(profile, colours),
    profile?.color_hex,
  );
  return { tones: profile?.colors ?? NO_TONES, swatches };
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
