// SPIKE, throwaway. Load the read-only listing fixture, then the app frame around the editor.
import { createRoot } from "react-dom/client";
import { init } from "./app/store.js";
import Root from "./shell/Root.jsx";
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
// Mockup only: a second sample on the custom listing, so the mockup layer's sample choice visibly
// changes {listing.sample.*}. The photo is a simulator order's; the proof is a 1024px copy of the first sample's.
const custom = listings.find((l) => l.kind === "custom");
if (custom && custom.samples.length === 1) {
  const [first] = custom.samples;
  const nameQ = custom.questions.find((q) => q.type === "text");
  custom.samples.push({ id: "s2", label: "Tabby", answers: nameQ ? { [nameQ.id]: "Mochi" } : {}, photo: "mock/s2-photo.jpg", proofs: { v1: "mock/s2-v1.png" } });
}
init(listings, saved);
createRoot(document.getElementById("root")).render(<Root />);
