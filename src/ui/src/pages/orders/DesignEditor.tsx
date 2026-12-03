import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ChatsCircleIcon } from "@phosphor-icons/react/dist/csr/ChatsCircle";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  orderImageUrl,
  type OrderPage,
  type StartRun,
  startDesignRun,
  startDesignSession,
  styleReferenceUrl,
} from "../../api/orders";
import { DesignStage } from "./DesignStage";
import { buyerName, buyerPhoto, modelHint, modelName, versionLabels } from "./orderText";
import {
  canStart,
  changeRequest,
  designLock,
  latestSession,
  revisionLine,
  workingStep,
} from "./tools";
import type { OrderActions } from "./useOrderPage";

type Job = StartRun["job"];

/** The run's starting models: an edit keeps the current version's model when the listing
 * still allows it; Generate new may use them all. */
function startingModels(page: OrderPage, job: Job): string[] {
  const listed = page.editor.models.map((m) => m.id);
  const current = page.order.versions.find((v) => v.id === page.order.current_version);
  return job === "edit" && current && listed.includes(current.model) ? [current.model] : listed;
}

function startingGenerations(page: OrderPage, job: Job): number {
  return Math.min(job === "edit" ? 2 : 4, page.editor.max_generations);
}

/** The most a run can cost: every generation on the dearest model ticked. */
function mostSpend(page: OrderPage, models: string[], generations: number): string {
  const costs = page.editor.models
    .filter((m) => models.includes(m.id))
    .map((m) => Number(m.cost ?? 0));
  return (Math.max(0, ...costs) * generations).toFixed(2);
}

/** interactions, *Design editor*: tells the design agent what to do. The job, the seller's
 * notes, the listing's models and a budget go to a headless run, or open the same skill in
 * T3 Code to work on it interactively. Either way new versions land in the strip. */
export function DesignEditor({ page, act }: { page: OrderPage; act: OrderActions }) {
  const { order } = page;
  const hasCurrent = order.current_version !== null;
  const [job, setJob] = useState<Job>(hasCurrent ? "edit" : "generate");
  const [notes, setNotes] = useState(() => changeRequest(page));
  const [models, setModels] = useState(() => startingModels(page, job));
  const [generations, setGenerations] = useState(() => startingGenerations(page, job));
  const [refusal, setRefusal] = useState("");
  const [opened, setOpened] = useState(false);
  const [sending, setSending] = useState(false);
  const locked = designLock(order);
  const step = workingStep(page);
  const blocked = locked !== null || !canStart(order, job);
  const spend = mostSpend(page, models, generations);
  const labels = versionLabels(order);
  const session = opened ? latestSession(page) : undefined;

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

  // One request at a time: a second click while T3 opens a session would open a second one.
  function once(send: () => Promise<string>, then: (why: string) => void) {
    if (sending) return;
    setSending(true);
    void send()
      .then(then)
      .finally(() => setSending(false));
  }

  function run() {
    setOpened(false);
    once(() => act(() => startDesignRun(order.receipt, request())), setRefusal);
  }

  function work() {
    once(
      () => act(() => startDesignSession(order.receipt, request())),
      (why) => {
        setRefusal(why);
        setOpened(why === "");
      },
    );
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
            Edit {(order.current_version && labels.get(order.current_version)) ?? "current"}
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
            {page.editor.models.map((m) => (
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
                max={page.editor.max_generations}
                value={generations}
                onChange={(e) =>
                  setGenerations(
                    Math.min(page.editor.max_generations, Math.max(1, Number(e.target.value) || 1)),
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
            <button
              type="button"
              className="btn btn-ghost"
              disabled={blocked || sending || models.length === 0}
              onClick={work}
              title="Open the same design skill in T3 Code and work on it together"
            >
              <ChatsCircleIcon aria-hidden="true" />
              Work on this with an agent
            </button>
            <span className="co-muted co-small">
              {revisionLine(order, page.editor.free_revisions)}
            </span>
          </div>
        )}
        {refusal && (
          <p className="ox-refused" role="alert">
            {refusal}
          </p>
        )}
        {session && (
          <p className="ox-done">
            <ArrowSquareOutIcon aria-hidden="true" />
            {`Opened a design session for #${order.receipt} in T3 Code. Versions you save there appear in the strip here.`}
            {session.link && (
              <a
                className="ox-link ox-link--flush"
                href={session.link}
                target="_blank"
                rel="noreferrer"
              >
                Open in T3 Code
              </a>
            )}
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
function Context({ page }: { page: OrderPage }) {
  const { order } = page;
  const photo = buyerPhoto(order);
  const said = page.timeline.filter(
    (e) => e.kind === "buyer_message" && e.payload.at_checkout !== true,
  );
  const texts = page.questions.filter((q) => q.type === "text");
  return (
    <div className="ox-refs">
      <figure>
        {photo ? (
          <img src={orderImageUrl(order.receipt, photo)} alt="The buyer's photo" />
        ) : (
          <span className="ox-refs__none">No photo</span>
        )}
        <figcaption>Buyer photo</figcaption>
      </figure>
      <figure>
        {page.editor.style_reference ? (
          <img
            src={styleReferenceUrl(order.receipt)}
            alt="The listing's style reference"
            className="ox-refs__ref"
          />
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
              {typeof e.payload.text === "string" ? e.payload.text : ""}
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
