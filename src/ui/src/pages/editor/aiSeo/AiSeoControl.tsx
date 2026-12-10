import { type ReactNode, useState, type Ref } from "react";
import { useNow } from "../../../hooks/useNow";
import { createPortal } from "react-dom";
import { useIsPhone } from "../../../phone/usePhone";
import type { AiSeoMode } from "./useAiSeoMode";

export function AiSeoControl({
  mode,
  buttonRef,
}: {
  mode: AiSeoMode;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const loading = mode.phase === "loading";
  const elapsed = useElapsed(loading ? mode.startedAt : null);
  const failure = mode.phase === "failed" ? failureMessage(mode.failure) : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const phone = useIsPhone();
  if (failure === null && dismissed !== null) setDismissed(null);
  return (
    <>
      <div
        className="seo-ai-mode-anchor phone:col-[1] phone:row-[3] phone:[justify-self:end]"
        tabIndex={!mode.available ? 0 : undefined}
        role="group"
        aria-label="AI Mode requirements"
        aria-describedby="seo-ai-mode-tip"
      >
        <button
          ref={buttonRef}
          className={
            loading
              ? "btn btn-secondary seo-ai-mode seo-ai-mode--busy"
              : "btn btn-secondary seo-ai-mode"
          }
          type="button"
          disabled={!mode.available || loading}
          onClick={mode.generate}
          aria-describedby="seo-ai-mode-tip"
        >
          <SparkleIcon /> AI Mode
        </button>

        <div id="seo-ai-mode-tip" className="tip seo-ai-mode-tip" role="tooltip">
          <AiModeTip mode={mode} loading={loading} />
        </div>
      </div>

      {loading && (
        <div className="seo-ai-mode-progress">
          {mode.run.phase === "queued" ? (
            <span className="seo-ai-mode-elapsed">Waiting for backup</span>
          ) : (
            <span className="seo-ai-mode-elapsed">
              Generating for {formatElapsed(elapsed)} seconds
            </span>
          )}
          {mode.run.origin === "batch" ? (
            <span className="seo-ai-mode-elapsed">Drafting as part of a batch</span>
          ) : (
            <button
              type="button"
              title="Stops waiting and discards the answer. The T3 thread may still finish in T3 Code."
              onClick={mode.cancel}
            >
              Cancel
            </button>
          )}
        </div>
      )}

      {mode.phase === "failed" && (
        <div className="seo-ai-mode-progress">
          <button type="button" onClick={mode.generate}>
            Try again
          </button>
        </div>
      )}

      {failure !== null && failure !== dismissed && (
        <OnBodyOnPhone phone={phone}>
          <div
            className="ai-failure-toast phone:top-auto phone:right-3 phone:bottom-[calc(var(--phone-tabbar-h)+var(--space-2))] phone:left-3 phone:w-auto"
            role="alert"
          >
            <p>{failure}</p>
            <button type="button" aria-label="Dismiss" onClick={() => setDismissed(failure)}>
              ×
            </button>
          </div>
        </OnBodyOnPhone>
      )}
    </>
  );
}

function AiModeTip({ mode, loading }: { mode: AiSeoMode; loading: boolean }) {
  if (loading) {
    return (
      <p className="seo-ai-mode-tip__note">
        Generating title, description and tag recommendations for your review
      </p>
    );
  }
  if (mode.available) {
    return (
      <p className="seo-ai-mode-tip__note">
        {mode.draftsBrief
          ? "Writes a brief from this design, then generates title, description and tag recommendations"
          : "Generates SEO fields using AI (title, description lead and tags)"}
      </p>
    );
  }
  return (
    <>
      <strong>Ready to use AI Mode?</strong>
      <ul>
        {mode.requirements.map((requirement) => (
          <li key={requirement.label} className={requirement.ready ? "is-ready" : "is-missing"}>
            {requirement.label}
          </li>
        ))}
      </ul>
      {mode.reason && <p>{mode.reason}</p>}
    </>
  );
}

function failureMessage(failure: string | null): string {
  return failure
    ? `AI Mode couldn’t finish: ${failure}`
    : "AI Mode couldn’t generate valid suggestions. Nothing changed.";
}

function useElapsed(startedAt: number | null): number {
  const now = useNow(250, startedAt !== null);
  if (startedAt === null) return 0;
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function SparkleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="14" height="14">
      <path
        className="seo-sparkle-primary"
        d="M8.2 2.2c.5 3.1 1.5 4.1 4.6 4.6-3.1.5-4.1 1.5-4.6 4.6-.5-3.1-1.5-4.1-4.6-4.6 3.1-.5 4.1-1.5 4.6-4.6Z"
      />
      <path
        className="seo-sparkle-secondary"
        d="M14.5 11.2c.3 2 1 2.7 3 3-2 .3-2.7 1-3 3-.3-2-1-2.7-3-3 2-.3 2.7-1 3-3Z"
      />
    </svg>
  );
}

function OnBodyOnPhone({ phone, children }: { phone: boolean; children: ReactNode }) {
  return phone ? createPortal(children, document.body) : children;
}
