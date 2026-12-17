// The order page around the header: what stays the same in every direction.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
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
import { useState, type ReactNode } from "react";
import etsy from "../../../src/pages/orders/brands/etsy.png";
import printify from "../../../src/pages/orders/brands/printify.png";
import art from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import photo from "../../assets/custom-orders/pet-french-bulldog.jpg";
import { date, full, verdict, type Order, type Stage } from "./_fixtures";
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

export function Tag({ order }: { order: Order }) {
  return <span className={`oh-tag oh-tag--${order.tag.tone}`}>{order.tag.label}</span>;
}

export const Receipt = ({ order }: { order: Order }) => <h1 className="oh-receipt">#{order.receipt}</h1>;

/** The listing editor's Open in button, with the order's two places. */
export function OpenIn() {
  const [open, setOpen] = useState(false);
  return (
    <div className="oh-openin">
      <button type="button" className="btn-quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ArrowSquareOutIcon aria-hidden="true" /> Open in <CaretDownIcon className="btn-quiet__caret" weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <button type="button" role="menuitem" className="menu__item" onClick={() => setOpen(false)}><Brand of="etsy" /> Etsy</button>
          <button type="button" role="menuitem" className="menu__item" onClick={() => setOpen(false)}><Brand of="printify" /> Printify</button>
        </div>
      )}
    </div>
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

/** Today's stage chain. */
export function Chain({ stages, phone = false }: { stages: Stage[]; phone?: boolean }) {
  return (
    <ol className={phone ? "oh-chain oh-chain--phone" : "oh-chain"} aria-label="Order progress">
      {stages.map((stage, i) => (
        <li key={stage.name} className={`oh-stage oh-stage--${stage.state} ${stages[i - 1]?.state === "done" ? "oh-stage--reached" : ""}`}>
          <span className="oh-stage__node" title={stage.name}>{STAGE_ICON[stage.name]}</span>
          {!phone && <span className="oh-stage__name">{stage.name}</span>}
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

/** The desktop page: `head` is what the direction changes. */
export function DesktopPage({ order, head }: { order: Order; head: ReactNode }) {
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
        <Chain stages={order.stages} />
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

export function PhonePage({ order, head }: { order: Order; head: ReactNode }) {
  return (
    <div className="oh-phone">
      <div className="oh-hero oh-checker"><img src={art} alt={ART} /></div>
      <span className="oh-pin oh-pin--back"><CaretLeftIcon weight="bold" aria-hidden="true" /> Orders</span>
      <span className="oh-pin oh-pin--more"><DotsThreeIcon weight="bold" aria-label="More actions" /></span>
      <div className="oh-sheet">
        {head}
        <div><Chain stages={order.stages} phone /><Steps order={order} /></div>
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
