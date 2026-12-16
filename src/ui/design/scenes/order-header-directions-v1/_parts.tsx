// The order page around the header: what stays the same in all four directions.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { ChatCircleDotsIcon } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CubeIcon } from "@phosphor-icons/react/dist/csr/Cube";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { PrinterIcon } from "@phosphor-icons/react/dist/csr/Printer";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { ThumbsUpIcon } from "@phosphor-icons/react/dist/csr/ThumbsUp";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import etsy from "../../../src/pages/orders/brands/etsy.png";
import printify from "../../../src/pages/orders/brands/printify.png";
import art from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import photo from "../../assets/custom-orders/pet-french-bulldog.jpg";
import { date, day, full, verdict, type Order, type Stage } from "./_fixtures";
import "./_page.css";
import "./_headers.css";

const ICONS = { etsy, printify };
export type BrandName = keyof typeof ICONS;

export function Brand({ of, size = 16 }: { of: BrandName; size?: number }) {
  return <img className="oh-brand" style={{ width: size, height: size }} src={ICONS[of]} alt="" />;
}

/** "4 days late" in red, "3 days early" in green. */
export function VerdictLine({ order }: { order: Order }) {
  const found = verdict(order);
  if (!found) return null;
  const Icon = found.tone === "late" ? WarningIcon : CheckCircleIcon;
  return (
    <span className={`oh-verdict oh-verdict--${found.tone}`} title={order.risk}>
      <Icon weight="fill" aria-hidden="true" /> {found.text}
    </span>
  );
}

/** The list's two lines: who bought it and who it goes to. */
export function People({ order }: { order: Order }) {
  return (
    <span className="oh-lines">
      <span className="oh-line">
        <Brand of="etsy" /> <span className="oh-soft">{order.to ? "Etsy buyer" : "Buyer"}</span> <b>{order.buyer}</b>
      </span>
      {order.to && (
        <span className="oh-line">
          <Brand of="printify" /> <span className="oh-soft">{order.to.gift ? "Gift for" : "Recipient"}</span> <b>{order.to.name}</b>
        </span>
      )}
    </span>
  );
}

/** The list's two dates. */
export function Dates({ order, across = false }: { order: Order; across?: boolean }) {
  if (order.etsy === undefined) return null;
  const late = verdict(order)?.tone === "late";
  const none = order.printify === undefined;
  return (
    <span className={across ? "oh-lines oh-lines--across" : "oh-lines oh-lines--dates"}>
      <span className="oh-line" title={`Etsy's ship-by date: ${full(order.etsy)}`}>
        <Brand of="etsy" /> <span className="oh-soft">Etsy</span> <b>{day(order.etsy)}</b>
      </span>
      <span className="oh-line" title={none ? order.risk : `Printify expects to ship it: ${full(order.printify!)}`}>
        <Brand of="printify" /> <span className="oh-soft">Printify</span>{" "}
        {none ? <span className="oh-soft">No date</span> : <b className={late ? "oh-late" : ""}>{day(order.printify!)}</b>}
      </span>
    </span>
  );
}

export function Tag({ order }: { order: Order }) {
  return <span className={`oh-tag oh-tag--${order.tag.tone}`}>{order.tag.label}</span>;
}

export const Receipt = ({ order }: { order: Order }) => <h1 className="oh-receipt">#{order.receipt}</h1>;

export function EtsyLink() {
  return (
    <a className="btn-quiet oh-out" href="#etsy" onClick={(event) => event.preventDefault()}>
      <ArrowSquareOutIcon aria-hidden="true" /> Open order on Etsy
    </a>
  );
}

const STAGE_ICON: Record<string, ReactNode> = {
  Photo: <CameraIcon weight="bold" />,
  Proof: <PenNibIcon weight="bold" />,
  "Buyer approval": <ThumbsUpIcon weight="bold" />,
  Printing: <PrinterIcon weight="bold" />,
  Shipped: <TruckIcon weight="bold" />,
  Delivered: <PackageIcon weight="bold" />,
  "Check-in": <ChatCircleDotsIcon weight="bold" />,
  Review: <StarIcon weight="bold" />,
};

/** Today's stage chain. `under` adds something below a stage's name. */
export function Chain({ stages, phone = false, under }: { stages: Stage[]; phone?: boolean; under?: Record<string, ReactNode> }) {
  return (
    <ol className={phone ? "oh-chain oh-chain--phone" : "oh-chain"} aria-label="Order progress">
      {stages.map((stage, i) => (
        <li key={stage.name} className={`oh-stage oh-stage--${stage.state} ${stages[i - 1]?.state === "done" ? "oh-stage--reached" : ""}`}>
          <span className="oh-stage__node" title={stage.name}>{STAGE_ICON[stage.name]}</span>
          {!phone && <span className="oh-stage__name">{stage.name}</span>}
          {under?.[stage.name]}
        </li>
      ))}
    </ol>
  );
}

export function Steps({ order }: { order: Order }) {
  const at = order.stages.findIndex((stage) => stage.state !== "done");
  return <span className="oh-steps">{`Step ${at + 1} of ${order.stages.length}`}</span>;
}

const NAV: [string, ReactNode][] = [
  ["Dashboard", <SquaresFourIcon key="d" />],
  ["Listings", <ListBulletsIcon key="l" />],
  ["Orders", <ReceiptIcon key="o" />],
  ["Batches", <CubeIcon key="b" />],
  ["Listing Templates", <StackIcon key="t" />],
];

function NextStep({ order }: { order: Order }) {
  return (
    <section className="oh-next" aria-label="Next step">
      <h2><WarningIcon weight="fill" aria-hidden="true" /> Ship-by date at risk</h2>
      <p>{`Printify expects to ship it on ${date(order.printify ?? 0)}. Etsy's ship-by date is ${full(order.etsy ?? 0)}.`}</p>
      <div className="oh-next__row">
        <label>
          New date{" "}
          <select className="input">
            <option>Wed 23 Dec (+6 days)</option>
            <option>Thu 24 Dec (+7 days)</option>
          </select>
        </label>
        <button type="button" className="btn btn-primary"><ArrowSquareOutIcon aria-hidden="true" /> Extend on Etsy</button>
      </div>
      <p>Etsy messages the buyer with the new date, and takes one change per order.</p>
    </section>
  );
}

const ART = "The design: a French bulldog in a cowboy hat";

/** The desktop page: `head` is what the direction changes, and `chain` for the one that does. */
export function DesktopPage({ order, head, chain }: { order: Order; head: ReactNode; chain?: ReactNode }) {
  return (
    <div className="oh-shell">
      <aside className="oh-side">
        <div className="oh-side__brand">
          <span><TShirtIcon size={20} /></span>
          <div><b>Listings</b><small>Naturally Inked Studio</small></div>
        </div>
        {NAV.map(([name, icon]) => (
          <span key={name} className={name === "Orders" ? "nav-item nav-item--active" : "nav-item"}>{icon} {name}</span>
        ))}
        <span className="nav-item oh-side__admin"><GearIcon /> Admin</span>
      </aside>
      <main className="oh-main">
        <span className="oh-crumb">Orders</span>
        {head}
        {chain ?? <Chain stages={order.stages} />}
        <div className="oh-body">
          <div className="oh-pair">
            <figure>
              <div className="oh-checker"><img src={art} alt={ART} /></div>
              <figcaption><b>Revision 0</b> · GPT Image 2</figcaption>
            </figure>
            <figure>
              <img src={photo} alt="The buyer's photo of their dog" />
              <figcaption>The buyer's photo</figcaption>
            </figure>
          </div>
          <div>
            <NextStep order={order} />
            <h2 className="oh-tl">Timeline</h2>
            <p className="oh-msg">Here is your proof. Does it look right?</p>
          </div>
        </div>
      </main>
    </div>
  );
}

export function PhonePage({ order, head, chain }: { order: Order; head: ReactNode; chain?: ReactNode }) {
  return (
    <div className="oh-phone">
      <div className="oh-hero oh-checker"><img src={art} alt={ART} /></div>
      <span className="oh-pin oh-pin--back"><CaretLeftIcon weight="bold" aria-hidden="true" /> Orders</span>
      <span className="oh-pin oh-pin--more"><DotsThreeIcon weight="bold" aria-label="More actions" /></span>
      <div className="oh-sheet">
        {head}
        {chain ?? <div><Chain stages={order.stages} phone /><Steps order={order} /></div>}
        <NextStep order={order} />
      </div>
    </div>
  );
}

/** The same header on other kinds of order, at the page's width. */
export function OtherOrders({ orders, render }: { orders: [string, Order][]; render: (order: Order) => ReactNode }) {
  return (
    <div className="oh-others">
      {orders.map(([what, order]) => (
        <section key={order.receipt}>
          <p className="oh-others__what">{what}</p>
          {render(order)}
        </section>
      ))}
    </div>
  );
}
