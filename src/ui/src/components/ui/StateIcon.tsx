import { Spinner } from "./Spinner";

/** Where a step stands: `todo` will run, `running` is under way, `done` and `failed` have ended,
 * and `idle` will not run (skipped, not reached). */
export type StepState = "todo" | "running" | "done" | "failed" | "idle";

/** The one step-state icon: a spinner while the step runs, otherwise a 16px circle that is filled
 * and marked once the step has something to say. */
export function StateIcon({ state }: { state: StepState }) {
  if (state === "running") return <Spinner size={16} />;
  return (
    <svg className="flex-none" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {state === "todo" && (
        <>
          <circle cx="8" cy="8" r="6.5" fill="var(--color-accent)" />
          <path d="M6.5 5.2 10.5 8l-4 2.8Z" fill="var(--color-bg)" />
        </>
      )}
      {state === "failed" && (
        <>
          <circle cx="8" cy="8" r="6.5" fill="var(--color-danger)" />
          <path d="M5 11 11 5" stroke="var(--color-bg)" strokeWidth="1.8" />
        </>
      )}
      {state === "done" && (
        <>
          <circle cx="8" cy="8" r="6.5" fill="var(--color-accent-2)" />
          <path
            d="m5 8.2 2 2 4-4.2"
            stroke="var(--color-bg)"
            strokeWidth="1.8"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {state === "idle" && (
        <circle
          cx="8"
          cy="8"
          r="5.5"
          fill="none"
          stroke="var(--color-neutral-400)"
          strokeWidth="2"
        />
      )}
    </svg>
  );
}
