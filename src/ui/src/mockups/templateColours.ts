import type { TemplateSummary } from "../types";

/** Whether a template keeps one photo per shirt colour (a vendor pack's `{template}-{colour}`
 * files); any other template prints every colour on its one photo. */
export const perColour = (t: TemplateSummary) => t.kind === "colour-matrix";

/** Whether `photo`'s colour names `colour`, as `Workspace.template_base_image`
 * finds a vendor pack's `{template}-{colour}` file by its trailing segments. */
export function namesColour(photo: string, colour: string): boolean {
  const tail = colour.split("-");
  return photo.split("-").slice(-tail.length).join("-") === colour;
}

/** Whether `t` can show a proof in `colour`. A colour chart's fixed shirts carry no colour of
 * their own, so it can show none (interactions, *Mockup*). */
export function hasPhoto(t: TemplateSummary, colour: string): boolean {
  if (t.kind === "multiple") return false;
  return !perColour(t) || t.photos.some((p) => p.colour != null && namesColour(p.colour, colour));
}

/** The colours of `colours` that `t` has a photo for, in their order. */
export function covered(t: TemplateSummary, colours: readonly string[]): string[] {
  return colours.filter((c) => hasPhoto(t, c));
}
