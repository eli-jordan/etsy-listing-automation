// The phone shell around the list: the app's own tab bar and page column, with nothing live in it.
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import type { ReactNode } from "react";
import { ShellSidebar } from "../../../src/shell/ShellSidebar";
import "../../../src/pages/orders/orders.css";
import "../../../src/phone/index.css";
import "../../../src/tailwind.css";

const TABS = [
  ["Dashboard", <SquaresFourIcon key="i" />],
  ["Listings", <ListBulletsIcon key="i" />],
  ["Orders", <ReceiptIcon key="i" />],
  ["Batches", <PackageIcon key="i" />],
  ["More", <DotsThreeIcon key="i" weight="bold" />],
] as const;

export function PhoneShell({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <ShellSidebar shopName={null} footer={null}>
        <nav className="sidebar__nav" aria-label="Sections">
          {TABS.map(([name, icon]) => (
            <button key={name} type="button" className={name === "Orders" ? "nav-item nav-item--active" : "nav-item"}>
              {icon}
              {name}
            </button>
          ))}
        </nav>
      </ShellSidebar>
      <main className="shell__main">{children}</main>
    </div>
  );
}
