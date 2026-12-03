import { useEffect, useState } from "react";
import { listTemplates } from "../api/calibrator";
import type { TemplateSummary } from "../types";
import { covered } from "./templateColours";

/** The colour a listing's proofs are mocked up in: the first of `colours` that `template` has
 * a photo for, as the picker previews it, else the first colour. The samples panel and the
 * phone's proof mockup summary show it. */
export function useProofColour(template: string | undefined, colours: string[]): string | null {
  const templates = useTemplates();
  const summary = templates.find((t) => t.name === template);
  const photographed = summary ? covered(summary, colours) : [];
  return photographed[0] ?? colours[0] ?? null;
}

/** The mockup templates, for the colours each has a photo for; none until they load. */
export function useTemplates(): TemplateSummary[] {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  useEffect(() => {
    let live = true;
    listTemplates().then(
      (loaded) => live && setTemplates(loaded),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return templates;
}
