import { useEffect, useState } from "react";
import { getMapReadiness, type MapReadiness, type PreparationJob } from "../api/preparation";
import type { TemplateSummary } from "../types";

/** Every Marigold template's map readiness, read in one request whenever the catalog, the
 * selection or a background row's job changes. The selected row is left to its editor. */
export function useTemplateReadiness(
  templates: TemplateSummary[],
  selected: string | null,
  jobs: PreparationJob[],
) {
  const key = JSON.stringify(templates.filter((t) => t.renderer === "marigold").map((t) => t.name));
  const jobKey = JSON.stringify(
    jobs
      .filter((job) => job.template !== selected)
      .map((job) => [job.template, job.id + job.phase]),
  );
  const [facts, setFacts] = useState<Record<string, MapReadiness>>({});
  useEffect(() => {
    if (key === "[]") return;
    let active = true;
    const controller = new AbortController();
    getMapReadiness(controller.signal).then(
      (readiness) => {
        if (active) setFacts(readiness);
      },
      () => {
        // The rows keep what they showed; selecting one shows the error.
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [key, selected, jobKey]);
  return facts;
}
