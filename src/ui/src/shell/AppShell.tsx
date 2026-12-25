import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PinterestLogoIcon } from "@phosphor-icons/react/dist/csr/PinterestLogo";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { ShapesIcon } from "@phosphor-icons/react/dist/csr/Shapes";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation, useMatches } from "react-router-dom";
import { workspaceQuery } from "../api/queries";
import { JumpButton } from "../jump/JumpButton";
import "../pages/admin/backup/backup.css";
import { useOrderList } from "../pages/orders/useOrderList";
import "../pages/orders/orders.css";
import { NAV_COUNT } from "../pages/orders/ui";
import { PullToRefresh } from "../phone/PullToRefresh";
import { useIsPhone } from "../phone/usePhone";
import { useAppBadge } from "../push/useAppBadge";
import { useOpenFromPush } from "../push/useOpenFromPush";
import { useBackupStatus } from "./backupStatus";
import { pageTitle } from "./pageTitle";
import { refreshNow, useData, useRefreshable } from "./query";
import { MoreTab, MockupsIcon } from "./MoreTab";
import { ShellSidebar } from "./ShellSidebar";
import { SimulatorBanner } from "./SimulatorBanner";
import { Alert } from "../components/ui/Alert";
import { ShownPath } from "../telemetry/usable";

function navClass({ isActive }: { isActive: boolean }): string {
  return isActive ? "nav-item nav-item--active" : "nav-item";
}

/** A page a phone keeps behind the tab bar's More. */
function rareClass(state: { isActive: boolean }): string {
  return `${navClass(state)} phone:hidden`;
}

/** Pages whose second segment is a tab of the first, not a page below it. */
const TABBED = /^\/pinterest\/(year|stats|settings)\/?$/;

/** A page below a section's list (an order, a listing, a batch, a pin): a phone hides the tab
 * bar. Pinterest's tabs have addresses of their own and keep it. */
function isDetail(pathname: string): boolean {
  return pathname.split("/").filter(Boolean).length >= 2 && !TABBED.test(pathname);
}

/** A page with a whole window to itself: no sidebar, no tab bar, no search, no gutters. */
const WHOLE = /^\/batches\/[^/]+\/review(\/|$)/;

function shellClass(pathname: string, isPhone: boolean): string {
  if (WHOLE.test(pathname)) return "shell shell--whole";
  return isPhone && isDetail(pathname) ? "shell shell--detail" : "shell";
}

export function AppShell() {
  const shopName = useData(workspaceQuery).data?.shop_name ?? null;
  const { pathname } = useLocation();
  const matches = useMatches();
  const warning = useBackupStatus({ polls: true }).view.banner;
  const isPhone = useIsPhone();
  const loadedNeedsYou = useOrderList({ page: false }).list?.needs_you;
  const needsYou = loadedNeedsYou ?? 0;
  useAppBadge(loadedNeedsYou ?? null);
  useOpenFromPush();
  const refreshable = useRefreshable();

  useEffect(() => {
    document.title = pageTitle(matches);
  }, [matches]);

  return (
    <div className={shellClass(pathname, isPhone)}>
      <ShellSidebar
        shopName={shopName}
        footer={
          <NavLink to="/admin" className={rareClass}>
            <GearIcon size={18} />
            Admin
            {warning && (
              <span
                className="bk-nav-dot ml-auto h-[8px] w-[8px] rounded-[50%] bg-warning [box-shadow:0_0_0_2px_var(--color-surface)]"
                role="img"
                aria-label="Backups need attention"
              />
            )}
          </NavLink>
        }
      >
        {!isPhone && !WHOLE.test(pathname) && <JumpButton />}
        <nav className="sidebar__nav">
          <NavLink to="/" end className={navClass}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
            </svg>
            Dashboard
          </NavLink>
          <NavLink to="/listings" className={navClass}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="4.5" cy="6" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="6" x2="20" y2="6" />
              <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="12" x2="20" y2="12" />
              <circle cx="4.5" cy="18" r="1.1" fill="currentColor" stroke="none" />
              <line x1="8.5" y1="18" x2="20" y2="18" />
            </svg>
            Listings
          </NavLink>
          <NavLink to="/orders" className={navClass}>
            <ReceiptIcon />
            Orders
            {needsYou > 0 && !isPhone && (
              <span className={`ml-auto ${NAV_COUNT}`} aria-label={`${needsYou} orders need you`}>
                {needsYou}
              </span>
            )}
          </NavLink>
          {/* On a phone Pinterest sits under More (interactions, *Where it sits*). */}
          <NavLink to="/pinterest" className={rareClass}>
            <PinterestLogoIcon />
            Pinterest
          </NavLink>
          <NavLink to="/batches" className={navClass}>
            <PackageIcon />
            Batches
          </NavLink>
          <NavLink to="/listing-templates" className={rareClass}>
            <StackIcon />
            Listing Templates
          </NavLink>
          <NavLink to="/templates" className={rareClass}>
            <MockupsIcon />
            Mockup Templates
          </NavLink>
          <NavLink to="/graphic-components" className={rareClass}>
            <ShapesIcon />
            Graphic components
          </NavLink>
          {isPhone && <MoreTab warning={Boolean(warning)} />}
        </nav>
      </ShellSidebar>

      <main className="shell__main">
        <PullToRefresh enabled={refreshable} onRefresh={refreshNow} />
        <SimulatorBanner />
        {warning && !pathname.startsWith("/admin") && (
          <Alert tone="warn" className="mb-4">
            {" "}
            <span>
              <strong>Backups need attention.</strong> {warning.message}
            </span>
            <Link
              to="/admin?section=backup"
              className="btn btn-secondary ml-auto flex-none phone:ml-0"
            >
              Open Backup
            </Link>
          </Alert>
        )}
        <ShownPath value={pathname}>
          <Outlet />
        </ShownPath>
      </main>
    </div>
  );
}
