import { useEffect, useState } from "react";
import type { PreparationJob } from "../api/preparation";
import { activePreparationStep } from "./preparationPresentation";
import { StateIcon, type StepState } from "./ui/StateIcon";
const stepLabels: Record<string, string> = {
  loading_models: "Loading models",
  normals: "Estimating surface direction",
  lighting: "Estimating garment lighting",
  depth: "Estimating depth",
  cpu_queued: "Waiting to build maps",
  building_maps: "Building maps",
  publication: "Publishing maps",
};
function heading(job: PreparationJob, queuePosition: string): string {
  if (job.waiting_for_backup) return "Waiting for backup";
  if (job.phase === "queued") return `Waiting in queue${queuePosition}`;
  return stepLabels[job.step] ?? job.step.replaceAll("_", " ");
}
/** A preparation step against the one running now. */
function stepState(step: number, active: number): StepState {
  if (step < active) return "done";
  return step === active ? "running" : "idle";
}

export function PreparationProgress({ job }: { job: PreparationJob }) {
  const [ticks, setTicks] = useState(0);
  const [base, setBase] = useState({ elapsed: job.elapsed, ticks });
  if (base.elapsed !== job.elapsed) setBase({ elapsed: job.elapsed, ticks });
  useEffect(() => {
    if (job.phase !== "running" && job.phase !== "cancelling") return;
    const timer = setInterval(() => setTicks((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [job.phase]);
  const active = activePreparationStep(job.step);
  const queuePosition = job.queue_position ? ` · ${job.queue_position}` : "";
  return (
    <>
      <p className="mg-row">
        <strong>{heading(job, queuePosition)}</strong>
        <span>{Math.floor(job.elapsed + ticks - base.ticks)}s</span>
      </p>
      <p className="hint m-0">
        {job.placements_completed} / {job.placements_total} placements
      </p>
      <ol className="mg-steps">
        {["Surface direction", "Garment lighting", "Depth", "Build maps"].map((label, i) => {
          const settledClass = i < active ? "mg-step--done" : "";
          return (
            <li key={label} className={i === active ? "mg-step--active" : settledClass}>
              <StateIcon state={stepState(i, active)} />
              {label}
            </li>
          );
        })}
      </ol>
    </>
  );
}
