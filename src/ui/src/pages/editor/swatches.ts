import { client, dataOf } from "../../api/client";
import { keepWhile, useData } from "../../shell/query";
import type { GarmentProfileSummary, TemplateSummary } from "../../types";

const NO_SWATCHES: Record<string, string> = {};

/** The template whose photo shows a garment's colours: its profile's preview template, when that
 * is a colour matrix. */
export function previewTemplate(
  profile: GarmentProfileSummary | undefined,
  templates: TemplateSummary[],
): string | null {
  const name = profile?.preview_template;
  if (!name) return null;
  const known = templates.find((t) => t.name === name);
  if (known !== undefined && known.kind !== "colour-matrix") return null;
  return name;
}

/** Every colour a listing can show: its garment's and its own, in name order. */
export function colourNamesOf(
  profile: GarmentProfileSummary | undefined,
  colors: readonly string[],
): string[] {
  return Array.from(new Set([...(profile ? Object.keys(profile.colors) : []), ...colors])).sort();
}

/** Each colour's swatch hex from `template`'s photo, read once for the Variants tab and the
 * phone's Variants row alike; none while it loads or when the template can't say. */
export function useSwatches(
  template: string | null,
  colourNames: readonly string[],
): Record<string, string> {
  return (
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
    }).data ?? NO_SWATCHES
  );
}
