// B, and the three that refine it. Each takes an order and whether it is on a phone.
import type { ReactNode } from "react";
import { day, EARLY, full, NO_DATE, SHIPPED, verdict, type Order } from "./_fixtures";
import { Brand, OpenIn, Receipt, Tag, VerdictLine, type BrandName } from "./_parts";

type Props = { order: Order; phone?: boolean };

export const OTHERS: [string, Order][] = [
  ["Buying for themselves, and early", EARLY],
  ["Ships to someone else, and Printify gives no date", NO_DATE],
  ["A gift that has shipped, so no ship dates", SHIPPED],
];

/** The number, status and item: the top of every header. */
export function Title({ order, phone }: Props) {
  return (
    <div className="oh-title">
      <Receipt order={order} /> <Tag order={order} />
      <span className="oh-item">{order.item}</span>
      {!phone && <OpenIn />}
    </div>
  );
}

function Side({ order, of }: { order: Order; of: BrandName }) {
  const buys = of === "etsy";
  const when = buys ? order.etsy : order.printify;
  const label = buys ? "Etsy buyer" : order.to ? (order.to.gift ? "Gift for" : "Recipient") : "Ships to";
  const late = !buys && verdict(order)?.tone === "late";
  return (
    <div className={`oh-b__side oh-b__side--${of}`}>
      <Brand of={of} size={30} />
      <span className="oh-b__who">
        <span className="oh-soft">{label}</span>
        <b>{buys ? order.buyer : (order.to?.name ?? "The buyer")}</b>
      </span>
      {order.etsy !== undefined && (
        <span className="oh-b__when">
          <span className="oh-soft">{buys ? "Ship by" : "Will ship"}</span>
          <b className={late ? "oh-late" : ""}>{when === undefined ? "No date" : day(when)}</b>
          {when !== undefined && <small>{full(when)}</small>}
        </span>
      )}
    </div>
  );
}

/** B: Etsy's side facing Printify's, each with its person and its date, the verdict between. */
export function SidesHeader({ order, phone }: Props) {
  return (
    <div className="oh-stackhead">
      <Title order={order} phone={phone} />
      <div className={phone ? "oh-b oh-b--phone" : "oh-b"}>
        <Side order={order} of="etsy" />
        <Side order={order} of="printify" />
        {verdict(order) && <span className="oh-b__seam"><VerdictLine order={order} /></span>}
      </div>
    </div>
  );
}

const personLabel = (order: Order) => (order.to?.gift ? "Gift for" : "Recipient");

function Fact({ of, label, children, side }: { of: BrandName; label: string; children: ReactNode; side?: ReactNode }) {
  return (
    <div className="oh-e__fact">
      <span className="oh-e__label"><Brand of={of} /> {label}</span>
      <span className="oh-e__value">{children}</span>
      {side}
    </div>
  );
}

/** "Tomorrow", then the calendar date in grey. */
function When({ n, late = false }: { n?: number; late?: boolean }) {
  if (n === undefined) return <b className="oh-late">None yet</b>;
  return <><b className={late ? "oh-late" : ""}>{day(n)}</b> <small>{full(n)}</small></>;
}
const isLate = (order: Order) => verdict(order)?.tone === "late";

/** E: one panel of evenly set facts, every label over its value. */
export function StripHeader({ order, phone }: Props) {
  return (
    <div className="oh-stackhead">
      <Title order={order} phone={phone} />
      <div className={phone ? "oh-panel oh-e oh-e--phone" : "oh-panel oh-e"}>
        <Fact of="etsy" label={order.to ? "Etsy buyer" : "Buyer"}><b>{order.buyer}</b></Fact>
        {order.to && <Fact of="printify" label={personLabel(order)}><b>{order.to.name}</b></Fact>}
        {order.etsy !== undefined && (
          <>
            <Fact of="etsy" label="Ship by"><When n={order.etsy} /></Fact>
            <Fact of="printify" label="Printify ships" side={<VerdictLine order={order} />}><When n={order.printify} late={isLate(order)} /></Fact>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ of, label, children }: { of: BrandName; label: string; children: ReactNode }) {
  return <div className="oh-f__row"><Brand of={of} size={18} /><span className="oh-soft">{label}</span><span>{children}</span></div>;
}

/** F: two cards, one for the people and one for the dates. */
export function CardsHeader({ order, phone }: Props) {
  return (
    <div className="oh-stackhead">
      <Title order={order} phone={phone} />
      <div className={phone ? "oh-f oh-f--phone" : "oh-f"}>
        <section className="oh-panel oh-f__card" aria-label="People">
          <div className="oh-f__rows">
            <Row of="etsy" label={order.to ? "Etsy buyer" : "Buyer"}><b>{order.buyer}</b></Row>
            {order.to && <Row of="printify" label={personLabel(order)}><b>{order.to.name}</b></Row>}
          </div>
        </section>
        {order.etsy !== undefined && (
          <section className="oh-panel oh-f__card" aria-label="Ship dates">
            <div className="oh-f__rows">
              <Row of="etsy" label="Ship by"><When n={order.etsy} /></Row>
              <Row of="printify" label="Will ship"><When n={order.printify} late={isLate(order)} /></Row>
            </div>
            <VerdictLine order={order} />
          </section>
        )}
      </div>
    </div>
  );
}

function Block({ order, of }: { order: Order; of: BrandName }) {
  const buys = of === "etsy";
  return (
    <div className="oh-g__side">
      <Brand of={of} size={34} />
      <div className="oh-g__lines">
        {buys || order.to ? (
          <span><b>{buys ? order.buyer : order.to?.name}</b> <span className="oh-soft">{buys ? (order.to ? "Etsy buyer" : "buyer") : order.to?.gift ? "gift recipient" : "recipient"}</span></span>
        ) : (
          <span className="oh-soft">Goes to the buyer</span>
        )}
        {order.etsy !== undefined && (
          <span><span className="oh-soft">{buys ? "Ship by" : order.printify === undefined ? "Ship date" : "Will ship"}</span> <When n={buys ? order.etsy : order.printify} late={!buys && isLate(order)} /></span>
        )}
      </div>
    </div>
  );
}

/** G: B's two sides with each side's facts kept together, and the verdict in a part of its own. */
export function VerdictHeader({ order, phone }: Props) {
  const found = verdict(order);
  const why = order.printify === undefined ? order.risk : found?.tone === "late" ? "after Etsy's ship-by date" : "before Etsy's ship-by date";
  return (
    <div className="oh-stackhead">
      <Title order={order} phone={phone} />
      <div className={phone ? "oh-panel oh-g oh-g--phone" : "oh-panel oh-g"}>
        <Block order={order} of="etsy" />
        <Block order={order} of="printify" />
        {found && (
          <div className={`oh-g__verdict oh-g__verdict--${found.tone}`}>
            <VerdictLine order={order} />
            <small>{why}</small>
          </div>
        )}
      </div>
    </div>
  );
}
