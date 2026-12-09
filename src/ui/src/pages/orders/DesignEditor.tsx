import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { useState } from "react";
import { Link } from "react-router-dom";
import { client } from "../../api/client";
import { ZoomImage } from "../../components/ZoomImage";
import {
  orderPath,
  orderImageUrl,
  type CustomOrderPage,
  type StartRun,
  styleReferenceUrl,
} from "../../api/orders";
import { DesignStage } from "./DesignStage";
import { buyerName, buyerPhoto, modelHint, modelName } from "./orderText";
import { workingStep } from "./tools";
import type { OrderActions } from "./useOrderPage";
import { BUYER_TINT, LINK_BASE, LOCKED, MESSAGE, REFUSED } from "./ui";
import { OrderStatusTag } from "./OrderStatusTag";

/** The dialog's two columns, or the phone sheet's one with the versions first; a phone on its
 * side has room for two again. */
const PLACE = {
  dialog: {
    design: "grid-cols-[minmax(0,1fr)_minmax(320px,40%)] gap-6",
    runOptions: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4",
    foot: "",
    result: "sticky",
    refs: "grid-cols-[repeat(3,1fr)]",
    said: "",
  },
  sheet: {
    design:
      "grid-cols-[minmax(0,1fr)] gap-3 phone-landscape:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]",
    runOptions: "grid-cols-[minmax(0,1fr)] gap-3",
    foot: "flex-col items-stretch [&_.btn]:justify-center",
    result: "static order-[-1] phone-landscape:sticky phone-landscape:order-[0]",
    refs: "grid-cols-[1fr_1fr]",
    said: "col-[1/-1]",
  },
};
type Place = (typeof PLACE)["sheet"];

const EYEBROW = "text-[10px] font-bold tracking-[0.09em] text-ink-60 uppercase";
const MODELS = "m-0 flex flex-col gap-[4px] p-0 text-[13px] [border:0]";
const LEGEND = "mb-[4px] p-0 text-[13px] font-semibold";
const REF_FIGURE = "m-0 flex flex-col gap-[4px] text-[11.5px] text-ink-65";
const REF = "aspect-square w-full rounded-sm";
const REF_NONE = `${REF} grid place-items-center bg-neutral-200 text-[12px] object-cover`;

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
/** `sheet`: in the phone's sheet, one column, the versions first; on its side, two again. */
export function DesignEditor({
  page,
  act,
  sheet = false,
}: {
  page: CustomOrderPage;
  act: OrderActions;
  sheet?: boolean;
}) {
  const place = PLACE[sheet ? "sheet" : "dialog"];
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
    once(
      () =>
        act(() =>
          client.POST("/api/orders/{receipt}/runs", {
            ...orderPath(order.receipt),
            body: request(),
          }),
        ),
      setRefusal,
    );
  }

  return (
    <div className={`grid [align-items:start] ${place.design}`}>
      <div className="flex flex-col gap-3">
        {locked && <p className={LOCKED}>{locked}</p>}
        <Context page={page} place={place} />

        <div className="seg self-start" role="radiogroup" aria-label="Job">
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

        <div className="field m-0">
          <label htmlFor="oxd-notes">Notes for the agent</label>
          <textarea
            className="[.field_&]:leading-[1.45]"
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
          <span className="mt-[4px] block text-[12px] text-ink-60">
            {job === "edit"
              ? "An edit keeps everything else. Spelling fixes always generate new, so the lettering comes out clean."
              : "The agent follows the listing's style and the design skill; notes only steer this order."}
          </span>
        </div>

        <div className={`grid [align-items:start] ${place.runOptions}`}>
          <fieldset className={MODELS}>
            <legend className={LEGEND}>Models · from the listing</legend>
            {page.custom.editor.models.map((m) => (
              <label key={m.id} className="flex items-center gap-[8px]">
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
                  <span className="text-ink-60">
                    {[m.cost === null ? null : `$${m.cost}`, modelHint(m.id)]
                      .filter(Boolean)
                      .map((part) => ` · ${part}`)
                      .join("")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className={MODELS}>
            <legend className={LEGEND}>Budget for this run</legend>
            <label className="flex items-center gap-[6px]">
              Up to
              <input
                className="input w-[56px] px-[6px] py-[2px] text-center"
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
            <span className="text-[12.5px] text-ink-60 [font-variant-numeric:tabular-nums]">
              {`At most $${spend}. A failed check is regenerated within this.`}
            </span>
          </fieldset>
        </div>

        {step !== null ? (
          <div
            className="flex items-center gap-3 rounded-md border border-divider bg-neutral-100 px-3 py-2"
            role="status"
            aria-label="Design agent working"
          >
            <OrderStatusTag tone="busy" label="Design agent working" />
            <span className="text-[12.5px]">{step}</span>
          </div>
        ) : (
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${place.foot}`}>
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
            <span className="text-ink-60 text-[12.5px]">{tools.revision_line}</span>
          </div>
        )}
        {refusal && (
          <p className={REFUSED} role="alert">
            {refusal}
          </p>
        )}
      </div>
      <div
        className={`top-0 flex flex-col gap-2 rounded-md border border-divider bg-neutral-100 p-3 ${place.result}`}
      >
        <span className={EYEBROW}>Versions</span>
        {hasCurrent ? (
          <DesignStage page={page} act={act} compact />
        ) : (
          <p className="text-ink-60 text-[12.5px]">The agent&apos;s versions appear here.</p>
        )}
      </div>
    </div>
  );
}

/** What the agent works from: the buyer's photo, the listing's style reference and what the
 * buyer said after ordering, with their text answers. */
function Context({ page, place }: { page: CustomOrderPage; place: Place }) {
  const { order } = page.custom;
  const photo = buyerPhoto(order);
  const said = page.entries.filter((e) => e.kind === "buyer_message" && !e.at_checkout);
  const texts = page.custom.questions.filter((q) => q.type === "text");
  return (
    <div className={`grid gap-2 ${place.refs}`}>
      <figure className={REF_FIGURE}>
        {photo ? (
          <ZoomImage full={orderImageUrl(order.receipt, photo)} label="the buyer's photo">
            <img
              className={`${REF} object-cover`}
              src={orderImageUrl(order.receipt, photo)}
              alt="The buyer's photo"
            />
          </ZoomImage>
        ) : (
          <span className={REF_NONE}>No photo</span>
        )}
        <figcaption>Buyer photo</figcaption>
      </figure>
      <figure className={REF_FIGURE}>
        {page.custom.editor.style_reference ? (
          <ZoomImage full={styleReferenceUrl(order.receipt)} label="the listing's style reference">
            <img
              src={styleReferenceUrl(order.receipt)}
              alt="The listing's style reference"
              className={`${REF} bg-[#fd01fc] object-contain`}
            />
          </ZoomImage>
        ) : (
          <span className={REF_NONE}>No style reference yet</span>
        )}
        <figcaption>
          Style ·{" "}
          <Link
            className={`${LINK_BASE} text-[11.5px] font-semibold text-accent-700`}
            to={`/listings/${encodeURIComponent(order.listing)}`}
          >
            set on the listing
          </Link>
        </figcaption>
      </figure>
      <div className={`flex min-w-0 flex-col gap-[6px] ${place.said}`}>
        <span className={EYEBROW}>What {buyerName(order.buyer_first_name)} said</span>
        {said.length > 0 ? (
          said.map((e) => (
            <p key={e.id} className={`${MESSAGE} ${BUYER_TINT} m-0 text-[12.5px]`}>
              {e.message ?? ""}
            </p>
          ))
        ) : (
          <p className="text-ink-60 text-[12.5px]">Nothing yet.</p>
        )}
        {texts.map((q) => (
          <span key={q.id} className="text-[12.5px] text-ink-60">
            {`${q.label}: ${order.answers[q.id] || "none"}`}
          </span>
        ))}
      </div>
    </div>
  );
}
