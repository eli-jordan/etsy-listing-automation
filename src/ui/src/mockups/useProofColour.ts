import { listTemplates } from "../api/calibrator";
import { useResource } from "../hooks/useResource";
import type { TemplateSummary } from "../types";
import { covered } from "./templateColours";

/** The colour a listing's proofs are mocked up in: the first of `colours` that `template` has
 * a photo for, as the picker previews it, else the first colour. The samples panel and the
 * proof mockup summary show it. */
export function useProofColour(template: string | undefined, colours: string[]): string | null {
  const templates = useTemplates();
  const summary = templates.find((t) => t.name === template);
  const photographed = summary ? covered(summary, colours) : [];
  return photographed[0] ?? colours[0] ?? null;
}

const NO_TEMPLATES: TemplateSummary[] = [];

/** The mockup templates, for the colours each has a photo for; none until they load. */
export function useTemplates(): TemplateSummary[] {
  return useResource(listTemplates).data ?? NO_TEMPLATES;
}
