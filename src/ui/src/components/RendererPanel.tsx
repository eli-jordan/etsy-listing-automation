import { PANEL_HEADING, REALISM } from "./calibratorUi";

const PROGRESS = "flex gap-2 border-y border-y-divider py-2";
import { PreparationProgress } from "./PreparationProgress";
import { preparationLabel, marigoldMapsReady } from "./preparationLabel";
import type { ReactNode } from "react";
import type { Preparation, Runtime } from "../api/preparation";
import { $api, apiQuery } from "../api/client";
import { useData } from "../shell/query";
import type { Renderer } from "../types";
import { mapStatusClass, preparationAction, prepareButtonLabel } from "./preparationPresentation";
export function RendererPanel({
  settings,
  renderer,
  onRendererChange,
  preparation,
  onPrepare,
  onCancel,
  pending,
  error,
}: {
  settings: (runtime: Runtime | null) => ReactNode;
  renderer: Renderer;
  onRendererChange: (renderer: Renderer["type"]) => void;
  preparation: Preparation | null;
  onPrepare: (action: "prepare" | "prepare_again" | "retry", resetMasksForPhoto?: boolean) => void;
  onCancel: () => void;
  pending: boolean;
  error: string;
}) {
  const runtimeRead = useData({
    ...apiQuery($api.queryOptions("get", "/api/marigold/runtime")),
    enabled: renderer.type === "marigold",
  });
  const runtime = runtimeRead.data ?? null;
  const runtimeError = runtimeRead.error?.message ?? "";
  const job = preparation?.active_job;
  // A CPU rebuild reuses saved predictions and takes seconds, so it gets a
  // spinner where the stages go -- not the GPU run's steps, timer and Cancel.
  const rebuilding = job?.kind === "rebuild";
  const label = pending ? "Preparing" : preparationLabel(preparation);
  const recovery = preparation?.maps.reason === "photo_changed";
  const action = preparationAction(preparation);
  return (
    <section className={`mg-preparation ${REALISM} [&_select]:w-full`}>
      <h3 className={PANEL_HEADING}>Renderer</h3>
      <select
        id="template-renderer"
        aria-label="Renderer"
        value={renderer.type}
        onChange={(e) => onRendererChange(e.target.value as Renderer["type"])}
      >
        <option value="photo-warp">Photo warp</option>
        <option value="marigold">Marigold</option>
      </select>
      {renderer.type === "marigold" && (
        <>
          <div className="flex items-center justify-between gap-2 text-sm">
            <strong>Template maps</strong>
            <span className={mapStatusClass(label)}>{label}</span>
          </div>
          {!job && preparation?.maps.state === "out_of_date" && preparation.maps.reason && (
            <p className="hint m-0">{preparation.maps.message}</p>
          )}
          {rebuilding && (
            <div className={`${PROGRESS} flex-row items-center text-sm`} role="status">
              <span className="dv-spinner" aria-hidden="true" />
              Rebuilding maps
            </div>
          )}
          {!rebuilding && job && (
            <div className={`${PROGRESS} flex-col`}>
              <PreparationProgress job={job} />
              <button
                className="btn btn-secondary w-full"
                disabled={pending || job.phase === "cancelling"}
                onClick={onCancel}
              >
                {job.phase === "cancelling" ? "Cancelling…" : "Cancel preparation"}
              </button>
            </div>
          )}
          {!rebuilding && !job && (
            <button
              type="button"
              className={
                "btn w-full " +
                (action === "prepare_again" && !recovery ? "btn-secondary" : "btn-primary")
              }
              disabled={pending || !preparation || !runtime?.available}
              onClick={() => onPrepare(action, recovery && action !== "retry")}
            >
              {prepareButtonLabel(action, recovery)}
            </button>
          )}
          {(preparation?.latest_job?.error || error) && (
            <p role="alert" className="m-0 text-sm text-accent-900">
              {error || preparation?.latest_job?.error}
            </p>
          )}
          {(!runtime?.available || runtimeError) && (
            <p className="hint m-0" role="status">
              {runtimeError || runtime?.problem || "Checking Marigold runtime…"}
            </p>
          )}
          {preparation &&
            marigoldMapsReady(preparation.maps) &&
            preparation.prepared_engine &&
            runtime?.engine_version &&
            preparation.prepared_engine !== runtime.engine_version && (
              <p className="hint m-0">
                These maps were prepared with {preparation.prepared_engine}. They remain usable.
                Prepare again to use {runtime.engine_version}.
              </p>
            )}
          {job && !rebuilding && (
            <p className="hint m-0">You can close this browser. Preparation will continue.</p>
          )}
          {!job && action === "retry" && (
            <p className="hint m-0">Completed steps will be reused.</p>
          )}
          {settings(runtime)}
        </>
      )}
    </section>
  );
}
