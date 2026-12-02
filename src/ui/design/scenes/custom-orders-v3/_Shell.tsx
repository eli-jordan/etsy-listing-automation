// App shell with the proposed Custom orders nav item (custom designs), highlighted on every frame here.
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import type { ReactNode } from "react";
import { ShellSidebar } from "../../../src/shell/ShellSidebar";
import "./_orders.css";

function DashboardIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
    </svg>
  );
}

function ListingsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <circle cx="4.5" cy="6" r="1.1" fill="currentColor" stroke="none" />
      <line x1="8.5" y1="6" x2="20" y2="6" />
      <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <line x1="8.5" y1="12" x2="20" y2="12" />
      <circle cx="4.5" cy="18" r="1.1" fill="currentColor" stroke="none" />
      <line x1="8.5" y1="18" x2="20" y2="18" />
    </svg>
  );
}

function MockupTemplatesIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <rect x="7.5" y="7.5" width="13.5" height="13.5" rx="2" />
      <path d="M3.5 15.5v-10a2 2 0 0 1 2-2h10" />
    </svg>
  );
}

/** `active` picks the highlighted nav item; `phone` uses the app's short tab labels. */
export function Shell({
  active = "orders",
  phone = false,
  children,
}: {
  active?: "orders" | "listings";
  phone?: boolean;
  children: ReactNode;
}) {
  const item = (key: string) => (key === active ? "nav-item nav-item--active" : "nav-item");
  return (
    <div className="shell">
      <ShellSidebar shopName="Naturally Inked Studio">
        <nav className="sidebar__nav">
          <span className="nav-item">
            <DashboardIcon />
            Dashboard
          </span>
          <span className={item("listings")} data-goto={phone ? "custom-orders-v3/listings-phone" : "custom-orders-v3/listings"} aria-current={active === "listings" ? "page" : undefined}>
            <ListingsIcon />
            Listings
          </span>
          <span className={item("orders")} data-goto={phone ? "custom-orders-v3/orders-phone" : "custom-orders-v3/orders"} aria-current={active === "orders" ? "page" : undefined}>
            <ReceiptIcon />
            {phone ? "Orders" : "Custom orders"}
            {!phone && <span className="co-nav-count">4</span>}
          </span>
          <span className="nav-item">
            <PackageIcon />
            Batches
          </span>
          <span className="nav-item">
            <StackIcon />
            {phone ? "Templates" : "Listing Templates"}
          </span>
          <span className="nav-item">
            <MockupTemplatesIcon />
            {phone ? "Mockups" : "Mockup Templates"}
          </span>
        </nav>
      </ShellSidebar>
      <main className="shell__main">{children}</main>
    </div>
  );
}
