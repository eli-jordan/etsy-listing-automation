// The Listings page with the small changes custom listings need: a Kind filter, a Custom tag on
// the row, a shortcut to the listing's open orders, and New listing choosing stock or custom.
// Filter and menu are live state, so the frame can be clicked through in play mode.
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import { useState } from "react";
import { StatusTag } from "../../../src/components/StatusTag";
import type { ListingStatus } from "../../../src/types";
import campCoffee from "../../assets/multi-artwork/camp-coffee.svg";
import takeAHike from "../../assets/multi-artwork/take-a-hike.svg";
import trailMix from "../../assets/multi-artwork/trail-mix.svg";
import cedarTrail from "../../assets/batch-create/cedar-trail.svg";
import fjord from "../../assets/batch-create/fjord-mornings.svg";
import nightHike from "../../assets/batch-create/night-hike-club.svg";
import metalCat from "../../assets/custom-orders/design-metal-nb-black-cat-cropped-v2.webp";
import westernGolden from "../../assets/custom-orders/design-western-gpt-golden-retriever.webp";
import { Shell } from "./_Shell";
import { go } from "./_parts";

export type Kind = "all" | "stock" | "custom";

type Row = {
  name: string;
  thumb: string;
  garment: string;
  status: ListingStatus;
  custom?: { open: number; needsYou: number };
  gesture?: string;
};

const ROWS: Row[] = [
  { name: "Western Pet Portrait Tee", thumb: westernGolden, garment: "Comfort Colors 1717", status: "dirty", custom: { open: 4, needsYou: 2 }, gesture: "Deploy" },
  { name: "Camp Coffee Tee", thumb: campCoffee, garment: "Comfort Colors 1717", status: "live", gesture: "Retire" },
  { name: "Metal Pet Tee", thumb: metalCat, garment: "Comfort Colors 1717", status: "live", custom: { open: 2, needsYou: 2 }, gesture: "Retire" },
  { name: "Take a Hike Tee", thumb: takeAHike, garment: "Comfort Colors 1717", status: "live", gesture: "Retire" },
  { name: "Cedar Trail Tee", thumb: cedarTrail, garment: "Bella+Canvas 3001", status: "deployed" },
  { name: "Fjord Mornings Tee", thumb: fjord, garment: "Comfort Colors 1717", status: "draft", gesture: "Deploy" },
  { name: "Night Hike Club Tee", thumb: nightHike, garment: "Gildan 18000 Hoodie", status: "live", gesture: "Retire" },
  { name: "Trail Mix Tee", thumb: trailMix, garment: "Comfort Colors 1717", status: "inactive" },
];

const KIND_LABEL: Record<Kind, string> = { all: "All kinds", stock: "Stock", custom: "Custom designs" };

const matches = (kind: Kind) => (r: Row) => kind === "all" || (kind === "custom") === Boolean(r.custom);

function CustomTag() {
  return <span className="tag tag-accent cls-kind">Custom</span>;
}

function OrdersLink({ row, compact = false }: { row: Row; compact?: boolean }) {
  if (!row.custom) return null;
  const { open, needsYou } = row.custom;
  return (
    <button
      type="button"
      className={compact ? "cls-orders cls-orders--compact" : "btn btn-ghost cls-orders"}
      data-route={go(compact ? "orders-phone" : "orders")}
    >
      {open} orders
      {needsYou > 0 && <span className="cls-orders__needs">{needsYou} need you</span>}
    </button>
  );
}

function NewListingMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div className="row-menu">
      <button type="button" className="btn btn-primary" aria-expanded={open} onClick={() => setOpen(!open)}>
        + New listing
        <CaretDownIcon weight="bold" size={12} aria-hidden="true" />
      </button>
      {open && (
        <div className="row-menu__panel cls-new">
          <button type="button" className="row-menu__item" onClick={() => setOpen(false)}>
            <ImageIcon size={18} aria-hidden="true" />
            <span>
              Stock listing
              <small>From a finished design file</small>
            </span>
          </button>
          <button type="button" className="row-menu__item" data-route={go("custom-listing")}>
            <UserFocusIcon size={18} aria-hidden="true" />
            <span>
              Custom design listing
              <small>Buyer sends a photo, you send a proof</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

export function ListingsScreen({ initialKind = "all" }: { initialKind?: Kind }) {
  const [kind, setKind] = useState<Kind>(initialKind);
  const rows = ROWS.filter(matches(kind));
  return (
    <Shell active="listings">
      <div className="page-head">
        <h1 className="page-head__title">Listings</h1>
        <span className="page-head__meta">{rows.length} shown</span>
        <div className="page-head__actions">
          <NewListingMenu />
        </div>
      </div>

      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search listings…" readOnly />
        <label className="toolbar__filter">
          <span className="toolbar__filter-label">Kind</span>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="toolbar__filter">
          <span className="toolbar__filter-label">Status</span>
          <select className="input" defaultValue="all">
            <option value="all">All statuses</option>
          </select>
        </label>
      </div>

      <table className="listings">
        <thead>
          <tr>
            <th>Listing</th>
            <th>Garment</th>
            <th>Status</th>
            <th className="listings__actions"> </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>
                <div className="listing-cell">
                  <span className="listing-hover">
                    <img className="listing-thumb" src={r.thumb} alt="" />
                    <button
                      type="button"
                      className="listing-row__link"
                      data-route={r.name === "Western Pet Portrait Tee" ? go("custom-listing") : undefined}
                    >
                      {r.name}
                    </button>
                  </span>
                  {r.custom && <CustomTag />}
                </div>
              </td>
              <td className="listing-row__garment">{r.garment}</td>
              <td>
                <StatusTag status={r.status} />
              </td>
              <td className="listings__actions">
                <OrdersLink row={r} />
                {r.gesture && (
                  <button type="button" className="btn btn-ghost">
                    {r.gesture}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}

export function ListingsPhoneScreen({ initialKind = "custom" }: { initialKind?: Kind }) {
  const [kind, setKind] = useState<Kind>(initialKind);
  const rows = ROWS.filter(matches(kind));
  const chips: { key: Kind; label: string }[] = [
    { key: "all", label: "All" },
    { key: "stock", label: "Stock" },
    { key: "custom", label: "Custom" },
  ];
  return (
    <Shell active="listings" phone>
      <div className="page-head">
        <h1 className="page-head__title">Listings</h1>
        <span className="page-head__meta">{rows.length} shown</span>
      </div>
      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search listings…" readOnly />
      </div>
      <div className="seg cls-kind-seg" role="radiogroup" aria-label="Kind">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={kind === c.key}
            className={kind === c.key ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => setKind(c.key)}
          >
            {c.label}
            <span className="co-muted co-num"> {ROWS.filter(matches(c.key)).length}</span>
          </button>
        ))}
      </div>
      <div className="m-chips" role="radiogroup" aria-label="Status">
        <button type="button" role="radio" aria-checked className="m-chip m-chip--on">
          All<span className="m-chip__count">{rows.length}</span>
        </button>
        {(["live", "dirty", "draft"] as ListingStatus[])
          .filter((s) => rows.some((r) => r.status === s))
          .map((s) => (
            <button key={s} type="button" role="radio" aria-checked={false} className="m-chip">
              {s[0].toUpperCase() + s.slice(1)}
              <span className="m-chip__count">{rows.filter((r) => r.status === s).length}</span>
            </button>
          ))}
      </div>
      <ul className="m-list" aria-label="Listings">
        {rows.map((r) => (
          <li key={r.name} className="m-row">
            <button
              type="button"
              className="m-row__main"
              data-route={r.name === "Western Pet Portrait Tee" ? go("custom-listing-phone") : undefined}
            >
              <img className="listing-thumb" src={r.thumb} alt="" />
              <span className="m-row__text">
                <span className="m-row__name">{r.name}</span>
                <span className="m-row__sub">
                  {r.custom ? <CustomTag /> : null}
                  {r.custom ? <OrdersLink row={r} compact /> : r.garment}
                </span>
              </span>
              <StatusTag status={r.status} />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="m-fab" aria-label="New listing" data-route={go("custom-listing-phone")}>
        <span aria-hidden="true">+</span>
      </button>
    </Shell>
  );
}
