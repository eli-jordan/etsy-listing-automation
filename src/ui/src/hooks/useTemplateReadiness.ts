import { useEffect, useState } from "react";
import { getMapReadiness, type MapReadiness, type PreparationJob } from "../api/preparation";
import type { TemplateSummary } from "../types";

const jobsKey = (jobs: PreparationJob[], selected: string | null) =>
  JSON.stringify(
    jobs
      .filter((job) => job.template !== selected)
      .map((job) => [job.template, job.id + job.phase]),
  );

/** Every Marigold template's map readiness, read in one request whenever the catalog or a
 * background row's job changes. The selected row's job is left to its editor, and choosing
 * another row reads nothing: the answer covers every template. */
export function useTemplateReadiness(
  templates: TemplateSummary[],
  selected: string | null,
  jobs: PreparationJob[],
) {
  const key = JSON.stringify(templates.filter((t) => t.renderer === "marigold").map((t) => t.name));
  const [seen, setSeen] = useState({ jobs, all: jobsKey(jobs, null), round: 0 });
  const all = jobsKey(jobs, null);
  if (seen.all !== all) {
    const moved = jobsKey(seen.jobs, selected) !== jobsKey(jobs, selected);
    setSeen({ jobs, all, round: moved ? seen.round + 1 : seen.round });
  }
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
  }, [key, seen.round]);
  return facts;
}
