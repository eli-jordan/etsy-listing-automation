import { useRef, useState } from "react";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { Row, UnitInput } from "./customDesignsParts";
import { usd, wholeOf, wholeProblem } from "./customDesignsPolicy";

// Custom designs → Orders: the order policy beside the order's timeline and the revisions,
// which follow the fields as they are typed. A field saves on leaving it, with any other
// field that is now valid and changed (a reply time that waited on a later print-anyway time).

type CustomDesigns = WorkspaceSettings["custom_designs"];
type Changes = Record<string, unknown>;

const AMOUNT = /^\d+(\.\d{1,2})?$/;
/** Revision cards shown before "Then": past this the row would wrap. */
const MOST_FREE_SHOWN = 6;

function priceOf(text: string): { value: number | null } | null {
  const amount = text.trim();
  if (amount === "") return { value: null };
  return AMOUNT.test(amount) && Number(amount) > 0 ? { value: Number(amount) } : null;
}

type Texts = { reply: string; printAfter: string; free: string; price: string };
type Values = { reply: number; printAfter: number; free: number; price: number | null };

function printProblem(r: number | null, pa: number | null): string | null {
  if (pa === null) return wholeProblem(1);
  if (r !== null && pa < r)
    return `At least the reply time (${r} hours), so nothing prints before the buyer could reply.`;
  return null;
}

/** Each field's value when it is valid, and each field's problem. */
function policyOf(texts: Texts) {
  const r = wholeOf(texts.reply, 1);
  const pa = wholeOf(texts.printAfter, 1);
  const f = wholeOf(texts.free, 0);
  const p = priceOf(texts.price);
  const errors = {
    reply: r === null ? wholeProblem(1) : null,
    printAfter: printProblem(r, pa),
    free: f === null ? wholeProblem(0) : null,
    price: p === null ? "An amount more than 0, with at most two decimals." : null,
  };
  const valid: Partial<Values> = {};
  if (r !== null && !errors.printAfter) valid.reply = r;
  if (pa !== null && !errors.printAfter) valid.printAfter = pa;
  if (f !== null) valid.free = f;
  if (p !== null) valid.price = p.value;
  return { r, pa, f, p, errors, valid };
}

const SETTING: Record<keyof Values, string> = {
  reply: "reply_within_hours",
  printAfter: "print_anyway_after_hours",
  free: "free_revisions",
  price: "extra_revision_price",
};

/** The valid values that differ from `held`, as settings changes; `held` takes them. */
function changed(valid: Partial<Values>, held: Values): Changes {
  const changes: Changes = {};
  for (const key of Object.keys(valid) as (keyof Values)[]) {
    const value = valid[key];
    if (value === undefined || value === held[key]) continue;
    changes[SETTING[key]] = value;
    (held as Record<keyof Values, number | null>)[key] = value;
  }
  return changes;
}

function priceTextOf(p: { value: number | null } | null): string {
  if (p === null) return "…";
  return p.value === null ? "a small fee" : usd(p.value);
}

export function OrdersTab({
  settings,
  processing,
  onSave,
}: {
  settings: CustomDesigns;
  processing: WorkspaceSettings["custom_processing"];
  onSave: (changes: Changes) => void;
}) {
  const savedPrice =
    settings.extra_revision_price == null ? null : Number(settings.extra_revision_price);
  const [reply, setReply] = useState(String(settings.reply_within_hours));
  const [printAfter, setPrintAfter] = useState(String(settings.print_anyway_after_hours));
  const [free, setFree] = useState(String(settings.free_revisions));
  const [price, setPrice] = useState(savedPrice == null ? "" : savedPrice.toFixed(2));
  const committed = useRef<Values>({
    reply: settings.reply_within_hours,
    printAfter: settings.print_anyway_after_hours,
    free: settings.free_revisions,
    price: savedPrice,
  });

  const { r, pa, f, p, errors, valid } = policyOf({ reply, printAfter, free, price });
  const commit = () => {
    const changes = changed(valid, committed.current);
    if (Object.keys(changes).length > 0) onSave(changes);
  };
  const priceText = priceTextOf(p);
  const freeCount = Math.min(f ?? 0, MOST_FREE_SHOWN);
  return (
    <div className="cds-grid">
      <section className="cds-card" aria-label="Order settings">
        <div className="cds-rows">
          <Row name="Reply within" hint="Stated in every proof." error={errors.reply}>
            <UnitInput
              label="Reply within, hours"
              text={reply}
              onText={setReply}
              onBlur={commit}
              unit="hours"
              invalid={errors.reply !== null}
            />
          </Row>
          <Row name="Print anyway after" hint="Never shown to the buyer." error={errors.printAfter}>
            <UnitInput
              label="Print anyway after, hours"
              text={printAfter}
              onText={setPrintAfter}
              onBlur={commit}
              unit="hours"
              invalid={errors.printAfter !== null}
            />
          </Row>
          <Row
            name="Free revisions"
            hint="The first change after them is still made, free; later ones wait for you."
            error={errors.free}
          >
            <UnitInput
              label="Free revisions"
              text={free}
              onText={setFree}
              onBlur={commit}
              unit={f === 1 ? "revision" : "revisions"}
              width={2}
              invalid={errors.free !== null}
            />
          </Row>
          <Row
            name="Extra revision price"
            hint="US dollars, by Etsy custom order. Empty says “a small fee”."
            error={errors.price}
          >
            <UnitInput
              label="Extra revision price, US dollars"
              text={price}
              onText={setPrice}
              onBlur={commit}
              prefix="$"
              width={5}
              invalid={errors.price !== null}
            />
          </Row>
          <Row name="Processing time" hint="The Etsy profile every custom listing deploys with.">
            <span className="cds-readonly">
              {processing.min_days} to {processing.max_days} business days
            </span>
          </Row>
        </div>
      </section>
      <section className="cds-card" aria-labelledby="cds-flow">
        <div className="cds-card__head">
          <h3 className="cds-card__title" id="cds-flow">
            How an order goes
          </h3>
        </div>
        <ol className="cds-flow">
          <li>
            <strong>Proof sent</strong>
            <span>The buyer is asked to reply within {r ?? "…"} hours.</span>
          </li>
          <li>
            <strong>After {r ?? "…"} hours, no reply</strong>
            <span>A reminder is drafted for you to send.</span>
          </li>
          <li>
            <strong>After {pa ?? "…"} hours, still no reply</strong>
            <span>The latest proof prints, and a printing notice is drafted.</span>
          </li>
        </ol>
        <h4 className="cds-card__sub">Revisions</h4>
        <div className="cds-rev" aria-label="Revisions and their price">
          {Array.from({ length: freeCount }, (_, i) => (
            <span key={i} className="cds-rev__step">
              Revision {i + 1}
              <small>Free</small>
            </span>
          ))}
          <span className="cds-rev__step">
            Revision {freeCount + 1}
            <small>Free, with a note that more cost extra</small>
          </span>
          <span className="cds-rev__step cds-rev__step--paid">
            Then
            <small>{priceText} each, by Etsy custom order</small>
          </span>
        </div>
      </section>
    </div>
  );
}
