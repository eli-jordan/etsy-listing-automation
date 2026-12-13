// SPIKE, throwaway. Load the read-only listing fixture, then the editor.
import { createRoot } from "react-dom/client";
import App from "./app/App.jsx";
import { init } from "./app/store.js";
import "./app/editor.css";

const listings = await (await fetch("fixture/listings.json")).json();
const saved = await fetch("/api/project")
  .then((r) => r.json())
  .catch(() => null);
// Display names: listings that share a short title get the next phrase of the full title.
for (const l of listings) {
  const twin = listings.some((o) => o !== l && o.shortTitle === l.shortTitle);
  l.label = twin ? `${l.shortTitle} · ${l.title.split(",")[1]?.trim() ?? l.name}` : l.shortTitle;
  for (const i of l.images) {
    const words = i.template.replace(/^cc1717-/, "").replaceAll("-", " ");
    i.mockup = words[0].toUpperCase() + words.slice(1);
  }
}
init(listings, saved);
createRoot(document.getElementById("root")).render(<App />);
