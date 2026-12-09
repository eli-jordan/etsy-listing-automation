import { type ReactNode, useRef, useState } from "react";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { Card, Columns, Row, STRONG, UnitInput } from "./customDesignsParts";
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
    <Columns>
      <Card label="Order settings">
        <div>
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
            <span className={STRONG}>
              {processing.min_days} to {processing.max_days} business days
            </span>
          </Row>
        </div>
      </Card>
      <Card title="How an order goes">
        <ol className="mx-0 mt-2 mb-0 grid list-none gap-3 border-l-2 border-l-[color-mix(in_srgb,var(--color-accent)_40%,transparent)] py-0 pr-0 pl-4">
          <FlowStep step="Proof sent">
            The buyer is asked to reply within {r ?? "…"} hours.
          </FlowStep>
          <FlowStep step={<>After {r ?? "…"} hours, no reply</>}>
            A reminder is drafted for you to send.
          </FlowStep>
          <FlowStep step={<>After {pa ?? "…"} hours, still no reply</>}>
            The latest proof prints, and a printing notice is drafted.
          </FlowStep>
        </ol>
        <h4 className="mx-0 mt-4 mb-2 text-[15px]">Revisions</h4>
        <div
          className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-[6px] phone:grid-cols-2"
          aria-label="Revisions and their price"
        >
          {Array.from({ length: freeCount }, (_, i) => (
            <RevisionStep key={i} name={<>Revision {i + 1}</>} price="Free" />
          ))}
          <RevisionStep
            name={<>Revision {freeCount + 1}</>}
            price="Free, with a note that more cost extra"
          />
          <RevisionStep paid name="Then" price={<>{priceText} each, by Etsy custom order</>} />
        </div>
      </Card>
    </Columns>
  );
}

/** A step of the order's timeline, on the line with its dot. */
function FlowStep({ step, children }: { step: ReactNode; children: ReactNode }) {
  return (
    <li className="relative grid gap-[2px] text-[13.5px] before:absolute before:top-[4px] before:left-[calc(-1*var(--space-4)-6px)] before:size-[10px] before:rounded-[50%] before:bg-accent before:[box-shadow:0_0_0_3px_var(--color-surface)] before:content-['']">
      <strong className="text-[14px]">{step}</strong>
      <span className="text-ink-66">{children}</span>
    </li>
  );
}

function RevisionStep({
  name,
  price,
  paid = false,
}: {
  name: ReactNode;
  price: ReactNode;
  paid?: boolean;
}) {
  return (
    <span
      className={`grid gap-[2px] [align-content:start] rounded-sm px-3 py-2 text-[13.5px] font-semibold ${paid ? "bg-accent-100 text-accent-900" : "bg-accent-2-100 text-accent-2-900"}`}
    >
      {name}
      <small className="text-[12px] leading-[1.35] font-normal">{price}</small>
    </span>
  );
}
