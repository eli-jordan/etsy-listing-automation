import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ZoomImage } from "../../components/ZoomImage";
import {
  orderImageUrl,
  type CustomOrderPage,
  type StartRun,
  startDesignRun,
  styleReferenceUrl,
} from "../../api/orders";
import { DesignStage } from "./DesignStage";
import { buyerName, buyerPhoto, modelHint, modelName } from "./orderText";
import { workingStep } from "./tools";
import type { OrderActions } from "./useOrderPage";

type Job = StartRun["job"];

/** The run's starting models: an edit keeps the current version's model when the listing
 * still allows it; Generate new may use them all. */
function startingModels(page: CustomOrderPage, job: Job): string[] {
  const listed = page.custom.editor.models.map((m) => m.id);
  const current = page.custom.order.versions.find(
    (v) => v.id === page.custom.order.current_version,
  );
  return job === "edit" && current && listed.includes(current.model) ? [current.model] : listed;
}

function startingGenerations(page: CustomOrderPage, job: Job): number {
  return Math.min(job === "edit" ? 2 : 4, page.custom.editor.max_generations);
}

/** The most a run can cost: every generation on the dearest model ticked. */
function mostSpend(page: CustomOrderPage, models: string[], generations: number): string {
  const costs = page.custom.editor.models
    .filter((m) => models.includes(m.id))
    .map((m) => Number(m.cost ?? 0));
  return (Math.max(0, ...costs) * generations).toFixed(2);
}

/** interactions, *Design editor*: tells the design agent what to do. The job, the seller's
 * notes, the listing's models and a budget go to a headless run, or open the same skill in
 * T3 Code to work on it interactively. Either way new versions land in the strip. */
export function DesignEditor({ page, act }: { page: CustomOrderPage; act: OrderActions }) {
  const { order } = page.custom;
  const hasCurrent = order.current_version !== null;
  const [job, setJob] = useState<Job>(hasCurrent ? "edit" : "generate");
  const [notes, setNotes] = useState(page.custom.change_request);
  const [models, setModels] = useState(() => startingModels(page, job));
  const [generations, setGenerations] = useState(() => startingGenerations(page, job));
  const [refusal, setRefusal] = useState("");
  const [sending, setSending] = useState(false);
  const { tools, version_labels: labels } = page.custom.presentation;
  const locked = tools.design_lock;
  const step = workingStep(page);
  const blocked = locked !== null || !(job === "edit" ? tools.can_edit : tools.can_generate);
  const spend = mostSpend(page, models, generations);
  const thread = page.custom.thread;

  function choose(next: Job) {
    setJob(next);
    setModels(startingModels(page, next));
    setGenerations(startingGenerations(page, next));
  }

  function request(): StartRun {
    return {
      job,
      notes,
      models,
      budget: { max_generations: generations, max_spend: spend },
    };
  }

  // One request at a time: a second click would queue a second run.
  function once(send: () => Promise<string>, then: (why: string) => void) {
    if (sending) return;
    setSending(true);
    void send()
      .then(then)
      .finally(() => setSending(false));
  }

  function run() {
    once(() => act(() => startDesignRun(order.receipt, request())), setRefusal);
  }

  return (
    <div className="oxd-design">
      <div className="ox-tool">
        {locked && <p className="ox-tool__locked">{locked}</p>}
        <Context page={page} />

        <div className="seg ox-seg" role="radiogroup" aria-label="Job">
          <button
            type="button"
            role="radio"
            aria-checked={job === "edit"}
            disabled={!hasCurrent}
            className={job === "edit" ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => choose("edit")}
          >
            Edit {(order.current_version && labels[order.current_version]) ?? "current"}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={job === "generate"}
            className={job === "generate" ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => choose("generate")}
          >
            Generate new
          </button>
        </div>

        <div className="field">
          <label htmlFor="oxd-notes">Notes for the agent</label>
          <textarea
            id="oxd-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              job === "edit"
                ? "What should change? e.g. make the bandana blue, lighten the ears"
                : "Anything to do differently this time (optional)"
            }
          />
          <span className="ox-help">
            {job === "edit"
              ? "An edit keeps everything else. Spelling fixes always generate new, so the lettering comes out clean."
              : "The agent follows the listing's style and the design skill; notes only steer this order."}
          </span>
        </div>

        <div className="oxd-run-opts">
          <fieldset className="ox-models">
            <legend>Models · from the listing</legend>
            {page.custom.editor.models.map((m) => (
              <label key={m.id} className="ox-model">
                <input
                  type="checkbox"
                  checked={models.includes(m.id)}
                  onChange={() =>
                    setModels(
                      models.includes(m.id) ? models.filter((x) => x !== m.id) : [...models, m.id],
                    )
                  }
                />
                <span>
                  {modelName(m.id)}
                  <span className="co-muted">
                    {[m.cost === null ? null : `$${m.cost}`, modelHint(m.id)]
                      .filter(Boolean)
                      .map((part) => ` · ${part}`)
                      .join("")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="ox-models oxd-budget">
            <legend>Budget for this run</legend>
            <label className="ox-model">
              Up to
              <input
                className="input oxd-num"
                type="number"
                aria-label="Generations"
                min={1}
                max={page.custom.editor.max_generations}
                value={generations}
                onChange={(e) =>
                  setGenerations(
                    Math.min(
                      page.custom.editor.max_generations,
                      Math.max(1, Number(e.target.value) || 1),
                    ),
                  )
                }
              />
              generations
            </label>
            <span className="co-small co-muted co-num">
              {`At most $${spend}. A failed check is regenerated within this.`}
            </span>
          </fieldset>
        </div>

        {step !== null ? (
          <div className="oxd-working" role="status" aria-label="Design agent working">
            <span className="co-state co-state--busy">
              <span className="co-state__dot" aria-hidden="true" />
              Design agent working
            </span>
            <span className="co-small">{step}</span>
          </div>
        ) : (
          <div className="ox-tool__foot">
            <button
              type="button"
              className="btn btn-primary"
              disabled={blocked || sending || models.length === 0}
              onClick={run}
            >
              <RobotIcon aria-hidden="true" />
              Run design agent
            </button>
            {thread?.link && (
              <a
                className="btn btn-ghost"
                href={thread.link}
                target="_blank"
                rel="noreferrer"
                title="The order's T3 thread: ask the agent there; versions it saves appear here"
              >
                <ArrowSquareOutIcon aria-hidden="true" />
                Open agent session
              </a>
            )}
            <span className="co-muted co-small">{tools.revision_line}</span>
          </div>
        )}
        {refusal && (
          <p className="ox-refused" role="alert">
            {refusal}
          </p>
        )}
      </div>
      <div className="oxd-result">
        <span className="ox-tool__eyebrow">Versions</span>
        {hasCurrent ? (
          <DesignStage page={page} act={act} compact />
        ) : (
          <p className="co-muted co-small">The agent&apos;s versions appear here.</p>
        )}
      </div>
    </div>
  );
}

/** What the agent works from: the buyer's photo, the listing's style reference and what the
 * buyer said after ordering, with their text answers. */
function Context({ page }: { page: CustomOrderPage }) {
  const { order } = page.custom;
  const photo = buyerPhoto(order);
  const said = page.entries.filter((e) => e.kind === "buyer_message" && !e.at_checkout);
  const texts = page.custom.questions.filter((q) => q.type === "text");
  return (
    <div className="ox-refs">
      <figure>
        {photo ? (
          <ZoomImage full={orderImageUrl(order.receipt, photo)} label="the buyer's photo">
            <img src={orderImageUrl(order.receipt, photo)} alt="The buyer's photo" />
          </ZoomImage>
        ) : (
          <span className="ox-refs__none">No photo</span>
        )}
        <figcaption>Buyer photo</figcaption>
      </figure>
      <figure>
        {page.custom.editor.style_reference ? (
          <ZoomImage full={styleReferenceUrl(order.receipt)} label="the listing's style reference">
            <img
              src={styleReferenceUrl(order.receipt)}
              alt="The listing's style reference"
              className="ox-refs__ref"
            />
          </ZoomImage>
        ) : (
          <span className="ox-refs__none">No style reference yet</span>
        )}
        <figcaption>
          Style ·{" "}
          <Link
            className="ox-link ox-link--flush"
            to={`/listings/${encodeURIComponent(order.listing)}`}
          >
            set on the listing
          </Link>
        </figcaption>
      </figure>
      <div className="oxd-said">
        <span className="ox-tool__eyebrow">What {buyerName(order.buyer_first_name)} said</span>
        {said.length > 0 ? (
          said.map((e) => (
            <p key={e.id} className="ox-tl__msg ox-tl__msg--buyer">
              {e.message ?? ""}
            </p>
          ))
        ) : (
          <p className="co-muted co-small">Nothing yet.</p>
        )}
        {texts.map((q) => (
          <span key={q.id} className="co-small co-muted">
            {`${q.label}: ${order.answers[q.id] || "none"}`}
          </span>
        ))}
      </div>
    </div>
  );
}
