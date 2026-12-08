// Shared pieces of the push mockup: the app shell on a phone, the iPhone around it (lock
// screen, Home Screen, the permission alert) and one notification banner.
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import type { ReactNode } from "react";
import { ShellSidebar } from "../../../src/shell/ShellSidebar";
import appIcon from "../../../public/apple-touch-icon.png";
import "../../../src/pages/admin/admin.css";
import "../../../src/pages/admin/settings.css";
import "../../../src/pages/orders/orders.css";
import "../../../src/phone/index.css";
import "./_ios.css";
import "./_push.css";

export const SHOP = "Naturally Inked Studio";
export { appIcon };

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

type Tab = "dashboard" | "orders" | "admin";

/** The app as the Home Screen app shows it: the page, and the tab bar along the bottom. */
export function PhoneApp({ active, children }: { active: Tab; children: ReactNode }) {
  const item = (tab: Tab) => (tab === active ? "nav-item nav-item--active" : "nav-item");
  return (
    <div className="shell">
      <ShellSidebar
        shopName={SHOP}
        footer={
          <span className={item("admin")} data-goto="push-notifications/admin-on">
            <GearIcon size={18} />
            Admin
          </span>
        }
      >
        <nav className="sidebar__nav">
          <span className={item("dashboard")} data-goto="push-notifications/dashboard">
            <Svg>
              <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
            </Svg>
            Dashboard
          </span>
          <span className="nav-item">
            <Svg>
              <circle cx="4.5" cy="6" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="6" x2="20" y2="6" />
              <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="12" x2="20" y2="12" />
              <circle cx="4.5" cy="18" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="18" x2="20" y2="18" />
            </Svg>
            Listings
          </span>
          <span className={item("orders")} data-goto="push-notifications/orders">
            <ReceiptIcon />
            Orders
          </span>
          <span className="nav-item">
            <PackageIcon />
            Batches
          </span>
          <span className="nav-item">
            <StackIcon />
            Templates
          </span>
          <span className="nav-item">
            <Svg>
              <rect x="7.5" y="7.5" width="13.5" height="13.5" rx="2" />
              <path d="M3.5 15.5v-10a2 2 0 0 1 2-2h10" />
            </Svg>
            Mockups
          </span>
        </nav>
      </ShellSidebar>
      <main className="shell__main">{children}</main>
    </div>
  );
}

/** Admin on a phone: the section chips with Notifications added, then the section. */
export function PhoneAdmin({ section, warn, children }: { section: "connected" | "notifications"; warn?: "connected"; children: ReactNode }) {
  const chips: [string, string, string][] = [
    ["connected", "Connected shops", "push-notifications/admin-alert"],
    ["notifications", "Notifications", "push-notifications/admin-on"],
    ["defaults", "Listing defaults", ""],
    ["ai", "AI", ""],
    ["rendering", "Template rendering", ""],
    ["custom", "Custom designs", ""],
    ["backup", "Backup", ""],
  ];
  return (
    <PhoneApp active="admin">
      <div className="adm-page">
        <div className="page-head">
          <h1 className="page-head__title">Admin</h1>
        </div>
        <nav className="adm-chips" aria-label="Admin sections">
          <div className="adm-chips__row">
            {chips.map(([id, label, goto]) => (
              <span key={id} className={id === section ? "adm-chip is-active" : "adm-chip"} data-goto={goto || undefined}>
                {label}
                {warn === id && <span className="adm-chip__warn pn-chip-warn" aria-label="Needs attention" />}
              </span>
            ))}
          </div>
        </nav>
        <div className="adm-body">{children}</div>
      </div>
    </PhoneApp>
  );
}

/** One switch row, built on the app's switch (`box-toggle`). */
export function Toggle({ label, hint, on }: { label: string; hint: string; on: boolean }) {
  return (
    <div className="pn-toggle">
      <span className="pn-toggle__text">
        <span className="pn-toggle__label">{label}</span>
        <span className="pn-toggle__hint">{hint}</span>
      </span>
      <span className="box-toggle">
        <button type="button" className="box-toggle__switch" role="switch" aria-checked={on} aria-label={label}>
          <i />
        </button>
      </span>
    </div>
  );
}

/* ——— The iPhone around the app ——— */

export function StatusBar({ time = "10:00", dark = false }: { time?: string; dark?: boolean }) {
  return (
    <div className={dark ? "ios-status ios-status--dark" : "ios-status"}>
      <span className="ios-status__time">{time}</span>
      <span className="ios-status__island" />
      <span className="ios-status__icons">
        <span className="ios-bars" />
        <span className="ios-battery" />
      </span>
    </div>
  );
}

/** A notification as iOS draws it: the app icon, the app name, when, a bold title and the body. */
export function Banner({ title, body, when, goto }: { title: string; body: string; when: string; goto?: string }) {
  return (
    <div className="ios-note" data-goto={goto}>
      <img className="ios-note__icon" src={appIcon} alt="" />
      <div className="ios-note__text">
        <div className="ios-note__top">
          <span className="ios-note__title">{title}</span>
          <span className="ios-note__when">{when}</span>
        </div>
        <p className="ios-note__body">{body}</p>
      </div>
    </div>
  );
}

const LISTING_CARDS: [string, number, string][] = [
  ["Draft", 12, "not applied yet"],
  ["Applied", 3, "applied — publish on Etsy"],
  ["Live", 148, "published on Etsy"],
  ["Edited", 2, "live, but edited since"],
];

/** The Dashboard, with the one-time card above the counts when `card` is given. */
export function Dashboard({ card }: { card?: ReactNode }) {
  return (
    <PhoneApp active="dashboard">
      <div className="page-head">
        <h1 className="page-head__title">Dashboard</h1>
        <div className="page-head__actions">
          <button type="button" className="btn btn-primary">
            + New listing
          </button>
        </div>
      </div>
      {card}
      <div className="stat-row">
        {LISTING_CARDS.map(([label, count, caption]) => (
          <span key={label} className="card stat-card stat-card--link">
            <span className="stat-card__label">{label}</span>
            <span className="stat-card__value">{count}</span>
            <span className="stat-card__caption">{caption}</span>
          </span>
        ))}
      </div>
    </PhoneApp>
  );
}

/** The one-time card: shown once, only in the Home Screen app, until turned on or dismissed. */
export function TurnOnCard() {
  return (
    <section className="pn-card" aria-label="Notifications">
      <img className="pn-card__icon" src={appIcon} alt="" />
      <h2 className="pn-card__title">Know when an order needs you</h2>
      <div className="pn-card__actions">
        <button type="button" className="btn btn-primary" data-goto="push-notifications/permission">
          Turn on notifications
        </button>
        <button type="button" className="btn btn-ghost" data-goto="push-notifications/dashboard">
          Not now
        </button>
      </div>
    </section>
  );
}
