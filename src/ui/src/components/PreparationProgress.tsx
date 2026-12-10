import { useEffect, useState } from "react";
import type { PreparationJob } from "../api/preparation";
import { activePreparationStep } from "./preparationPresentation";
import { StateIcon, type StepState } from "./ui/StateIcon";

/** A step, with a short rule joining it to the next. */
const STEP =
  "relative flex items-center gap-1 text-2xs not-last:after:absolute not-last:after:top-[14px] not-last:after:left-[6px] not-last:after:h-[7px] not-last:after:border-l not-last:after:border-l-divider not-last:after:content-['']";

function stepTone(step: number, active: number): string {
  if (step === active) return "font-bold text-accent-800";
  return step < active ? "text-accent-2-800" : "text-neutral-700";
}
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
      <p className="m-0 flex items-center justify-between gap-2 text-xs [&_span]:tabular-nums">
        <strong>{heading(job, queuePosition)}</strong>
        <span>{Math.floor(job.elapsed + ticks - base.ticks)}s</span>
      </p>
      <p className="hint m-0">
        {job.placements_completed} / {job.placements_total} placements
      </p>
      <ol className="m-0 flex list-none flex-col gap-2 p-0 [&_svg]:size-[13px]">
        {["Surface direction", "Garment lighting", "Depth", "Build maps"].map((label, i) => {
          return (
            <li key={label} className={`${STEP} ${stepTone(i, active)}`}>
              <StateIcon state={stepState(i, active)} />
              {label}
            </li>
          );
        })}
      </ol>
    </>
  );
}
