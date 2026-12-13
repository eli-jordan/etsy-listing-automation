// SPIKE, throwaway. The app frame around the overlay editor: the real app's sidebar and pages
// (shell/AppShell.tsx), hash-routed. Desktop only.
import { useEffect, useState } from "react";
import { ComponentsPage } from "./ComponentsPage.jsx";
import { ComponentEditor, ImageEditor, syncEditor } from "./EditorScreen.jsx";
import { Ico } from "./icons.jsx";
import { ListingPage, ListingsPage, PageHead } from "./ListingPage.jsx";
import { go, useRoute } from "./router.js";
import "./shell.css";

const FORM = "overlay-shell:editor-form";

const NAV = [
  { to: "/", page: "dashboard", label: "Dashboard", icon: "dashboard" },
  { to: "/listings", page: "listings", label: "Listings", icon: "listings" },
  { to: "/orders", page: "orders", label: "Orders", icon: "orders" },
  { to: "/batches", page: "batches", label: "Batches", icon: "batches" },
  { to: "/listing-templates", page: "listing-templates", label: "Listing Templates", icon: "stack", rare: true },
  { to: "/templates", page: "templates", label: "Mockup Templates", icon: "mockups", rare: true },
  { to: "/components", page: "components", label: "Graphic components", icon: "components", rare: true, isNew: true },
];

export default function Root() {
  const route = useRoute();
  const [form, setForm] = useState(() => localStorage.getItem(FORM) ?? "page");
  useEffect(() => syncEditor(route), [route]);
  useEffect(() => {
    document.title = { listing: route.name, component: "Graphic component", components: "Graphic components" }[route.page] ?? "Listings";
  }, [route]);

  let screen;
  if (route.page === "listing" && route.edit && form === "page") screen = <ImageEditor route={route} form="page" />;
  else if (route.page === "component") screen = <ComponentEditor route={route} />;
  else
    screen = (
      <Shell route={route}>
        {route.page === "listings" ? (
          <ListingsPage />
        ) : route.page === "listing" ? (
          <ListingPage name={route.name} tab={route.tab} />
        ) : route.page === "components" ? (
          <ComponentsPage />
        ) : (
          <Placeholder route={route} />
        )}
        {route.page === "listing" && route.edit && form === "dialog" && <ImageEditor route={route} form="dialog" />}
      </Shell>
    );
  return (
    <>
      {screen}
      <FormSwitch
        form={form}
        onChange={(f) => {
          localStorage.setItem(FORM, f);
          setForm(f);
        }}
      />
    </>
  );
}

function Shell({ route, children }) {
  const active = route.page === "listing" ? "listings" : route.page === "component" ? "components" : route.page;
  return (
    <div className="rs rs-shell">
      <aside className="rs-sidebar">
        <div className="rs-sidebar__brand">
          <div className="rs-brand-mark">
            <Ico name="shirt" size={18} stroke="var(--color-bg)" strokeWidth={1.9} />
          </div>
          <div>
            <div className="rs-brand-name">Listings</div>
            <div className="rs-brand-shop">
              <span className="rs-dot" /> Naturally Inked Studio
            </div>
          </div>
        </div>
        <nav className="rs-sidebar__nav">
          {NAV.map((n) => (
            <a
              key={n.to}
              href={`#${n.to}`}
              className={`rs-nav-item ${active === n.page ? "rs-nav-item--active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                go(n.to);
              }}
            >
              <Ico name={n.icon} size={19} />
              {n.label}
              {n.isNew && <span className="rs-new">New</span>}
            </a>
          ))}
        </nav>
        <div className="rs-sidebar__foot">
          <a
            href="#/admin"
            className={`rs-nav-item ${active === "admin" ? "rs-nav-item--active" : ""}`}
            onClick={(e) => {
              e.preventDefault();
              go("/admin");
            }}
          >
            <Ico name="gear" size={18} />
            Admin
          </a>
        </div>
      </aside>
      <main className="rs-main">{children}</main>
    </div>
  );
}

function Placeholder({ route }) {
  const label = NAV.find((n) => n.page === route.page)?.label ?? (route.page === "admin" ? "Admin" : route.page);
  return (
    <>
      <PageHead title={label} />
      <div className="rs-stub">
        <Ico name="info" size={18} />
        <span>
          {label} isn&apos;t part of this mockup. Open <b>Listings</b> or <b>Graphic components</b>.
        </span>
      </div>
    </>
  );
}

/** Mockup-only: compare the image editor as its own page or as a dialog over the Images tab. */
function FormSwitch({ form, onChange }) {
  return (
    <div className="rs-form-switch" role="group" aria-label="Mockup: image editor form">
      <span className="rs-form-switch__label">Mockup</span>
      {["page", "dialog"].map((f) => (
        <button key={f} type="button" aria-pressed={form === f} className={form === f ? "on" : ""} onClick={() => onChange(f)}>
          {f === "page" ? "Page" : "Dialog"}
        </button>
      ))}
    </div>
  );
}
