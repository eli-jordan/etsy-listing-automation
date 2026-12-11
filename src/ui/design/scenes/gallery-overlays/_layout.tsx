import "../../screens/multiArtwork/fakeApi";
import type { ReactNode } from "react";
import "../../../src/tailwind.css";
import "./_go.css";

const NAV = ["Dashboard", "Listings", "Orders", "Batches", "Listing Templates", "Mockup Templates", "Admin"];

/** A light stand-in for the app shell (the real AppShell needs a data router the canvas lacks). */
export default function GalleryOverlaysLayout({ children }: { children: ReactNode }) {
  return (
    <div className="go-app">
      <aside className="go-side" aria-label="Main">
        <strong className="go-brand">Listings</strong>
        {NAV.map((n) => (
          <span key={n} className={n === "Listings" ? "go-nav go-nav--on" : "go-nav"}>
            {n}
          </span>
        ))}
      </aside>
      <main className="go-main">{children}</main>
    </div>
  );
}
