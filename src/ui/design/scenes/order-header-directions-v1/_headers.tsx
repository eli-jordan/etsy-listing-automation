// The four headers. Each takes an order and whether it is on a phone.
import { date, day, EARLY, full, NO_DATE, SHIPPED, verdict, weekday, type Order } from "./_fixtures";
import { Brand, Chain, Dates, EtsyLink, People, Receipt, Steps, Tag, VerdictLine, type BrandName } from "./_parts";

type Props = { order: Order; phone?: boolean };

export const OTHERS: [string, Order][] = [
  ["Buying for themselves, and early", EARLY],
  ["Ships to someone else, and Printify gives no date", NO_DATE],
  ["A gift that has shipped, so no ship dates", SHIPPED],
];

/** The number, status and item: the top of B, C and D. */
export function Title({ order, phone }: Props) {
  return (
    <div className="oh-title">
      <Receipt order={order} /> <Tag order={order} />
      <span className="oh-item">{order.item}</span>
      {!phone && <EtsyLink />}
    </div>
  );
}

/** A: the list's own two blocks, beside the number. */
export function ListHeader({ order, phone }: Props) {
  if (phone)
    return (
      <div className="oh-stackhead">
        <Title order={order} phone />
        <People order={order} />
        <div className="oh-a__when">
          <Dates order={order} across />
          <VerdictLine order={order} />
        </div>
      </div>
    );
  return (
    <div className="oh-a">
      <div className="oh-a__id">
        <span><Receipt order={order} /> <Tag order={order} /></span>
        <span className="oh-item">{order.item}</span>
      </div>
      <People order={order} />
      {order.etsy !== undefined && (
        <div className="oh-a__when">
          <Dates order={order} />
          <VerdictLine order={order} />
        </div>
      )}
      <EtsyLink />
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

function DateLine({ order, phone }: Props) {
  const { etsy, printify } = order;
  if (etsy === undefined) return null;
  const span = Math.max(etsy, printify ?? 4) + 1;
  const at = (n: number) => ((n + 0.5) / (span + 1)) * 100;
  const from = Math.min(etsy, printify ?? etsy);
  const to = Math.max(etsy, printify ?? etsy);
  const bar = (a: number, b: number) => ({ left: `${at(a)}%`, width: `${at(b) - at(a)}%` });
  return (
    <div className="oh-c__line">
      <span className="oh-c__rail" />
      <span className="oh-c__safe" style={bar(0, from)} />
      {to > from && (
        <>
          <span className={`oh-c__gap oh-c__gap--${verdict(order)?.tone}`} style={bar(from, to)} />
          <span className="oh-c__verdict" style={{ left: `${(at(from) + at(to)) / 2}%` }}><VerdictLine order={order} /></span>
        </>
      )}
      {Array.from({ length: span + 1 }, (_, n) => (
        <span key={n} className={n === 0 ? "oh-c__day oh-c__day--today" : "oh-c__day"} style={{ left: `${at(n)}%` }}>
          <i />
          {n === 0 ? "Today" : phone ? weekday(n) : `${weekday(n)} ${date(n).split(" ")[0]}`}
        </span>
      ))}
      <span className="oh-c__pin" style={{ left: `${at(etsy)}%` }} title={`Etsy's ship-by date: ${full(etsy)}`}><Brand of="etsy" size={24} /></span>
      {printify === undefined ? (
        <span className="oh-c__none"><Brand of="printify" /> No date from Printify</span>
      ) : (
        <span className="oh-c__pin" style={{ left: `${at(printify)}%` }} title={`Printify expects to ship it: ${full(printify)}`}><Brand of="printify" size={24} /></span>
      )}
    </div>
  );
}

/** C: both dates on one line of days, so the gap is something you see. */
export function LineHeader({ order, phone }: Props) {
  return (
    <div className="oh-stackhead">
      <Title order={order} phone={phone} />
      <div className={phone ? "oh-c oh-c--phone" : "oh-c"}>
        <People order={order} />
        <DateLine order={order} phone={phone} />
      </div>
    </div>
  );
}

function End({ order, of }: { order: Order; of: BrandName }) {
  const label = of === "etsy" ? (order.to ? "Etsy buyer" : "Buyer") : order.to?.gift ? "Gift for" : "Recipient";
  return (
    <span className="oh-d__end">
      <Brand of={of} size={26} />
      <span>
        <span className="oh-soft">{label}</span>
        <b>{of === "etsy" ? order.buyer : order.to?.name}</b>
      </span>
    </span>
  );
}

/** D: the stages run from the buyer to the recipient, and the ship dates hang off Shipped. */
export function JourneyChain({ order, phone }: Props) {
  const dates = order.etsy !== undefined && (
    <span className="oh-d__dates">
      <Dates order={order} />
      <VerdictLine order={order} />
    </span>
  );
  if (phone)
    return (
      <div className="oh-d oh-d--phone">
        <div className="oh-d__ends">
          <End order={order} of="etsy" />
          {order.to && <End order={order} of="printify" />}
        </div>
        <Chain stages={order.stages} phone />
        <div className="oh-d__foot">
          <Steps order={order} />
          {dates}
        </div>
      </div>
    );
  return (
    <div className="oh-d">
      <End order={order} of="etsy" />
      <Chain stages={order.stages} under={dates ? { Shipped: dates } : undefined} />
      {order.to && <End order={order} of="printify" />}
    </div>
  );
}
