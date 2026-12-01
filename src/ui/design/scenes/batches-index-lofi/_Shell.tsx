// Inert app shell with the proposed Batches nav item, highlighted on every frame here.
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import type { ReactNode } from "react";
import { ShellSidebar } from "../../../src/shell/ShellSidebar";
import "./_wf.css";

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

/** `home` is the frame the Batches nav item returns to (each direction keeps its own).
 * `styled` drops the wireframe kit so the page wears the app's own stylesheet. */
export function Shell({
  home,
  styled = false,
  phone = false,
  children,
}: {
  home: string;
  styled?: boolean;
  /** The app's phone labels (Templates, Mockups) for the bottom tab bar. */
  phone?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="shell">
      <ShellSidebar shopName="North & Pine Studio">
        <nav className="sidebar__nav">
          <span className="nav-item">
            <DashboardIcon />
            Dashboard
          </span>
          <span className="nav-item">
            <ListingsIcon />
            Listings
          </span>
          <span className="nav-item nav-item--active" data-goto={home} aria-current="page">
            <PackageIcon />
            Batches
          </span>
          <span className="nav-item" data-goto="batch-create-lofi/templates">
            <StackIcon />
            {phone ? "Templates" : "Listing Templates"}
          </span>
          <span className="nav-item">
            <MockupTemplatesIcon />
            {phone ? "Mockups" : "Mockup Templates"}
          </span>
        </nav>
      </ShellSidebar>
      <main className={styled ? "shell__main" : "shell__main wf"}>{children}</main>
    </div>
  );
}
