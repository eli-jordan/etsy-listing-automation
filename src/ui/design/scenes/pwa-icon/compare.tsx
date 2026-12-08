import { AppIcon } from "./_home";
import { DRAWN, GENERATED, type Direction } from "./_icons";

export const meta = {
  title: "All icons and names side by side",
  viewport: "laptop",
  description: "Six Kittl icons (A-F) and five hand-drawn ones, big and at true Home Screen size on light and dark wallpapers, with the name shortlist.",
};

const NAMES: { name: string; why: string }[] = [
  { name: "Print Run", why: "A batch of shirts off the press. Says making, not just listing." },
  { name: "Inkwell", why: "Where the ink comes from; warm, a little old-fashioned." },
  { name: "Inked", why: "From Naturally Inked, five letters, never truncates." },
  { name: "NI Studio", why: "The shop's initials; clear whose app it is." },
  { name: "Backroom", why: "The shop's back office, behind the Etsy storefront." },
  { name: "Listings", why: "No change. Undersells orders, proofs and samples." },
];

function Strip({ items, tone }: { items: Direction[]; tone: "warm" | "dark" }) {
  return (
    <div className={`pc-strip hs--${tone}`}>
      {items.map((d) => (
        <AppIcon key={d.key} icon={<d.Icon size={64} />} name={d.name} />
      ))}
    </div>
  );
}

export default function Frame() {
  const all = [...GENERATED, ...DRAWN];
  return (
    <div className="pc">
      <h1>Home Screen icon and name</h1>
      <p>
        Pick an icon and a name; they mix freely. Judge the icons in the strips below, at the 64px a phone shows them,
        not at the big size.
      </p>

      <div className="pc-row">
        {GENERATED.map((d) => (
          <div className="pc-card" key={d.key}>
            <div className="pi-big">
              <d.Icon size={168} />
            </div>
            <h2>
              <span className="pc-key">{d.key.toUpperCase()}</span>
              {d.name}
            </h2>
            <p>{d.idea}</p>
          </div>
        ))}
      </div>

      <Strip items={all} tone="warm" />
      <Strip items={all} tone="dark" />

      <h1 style={{ marginTop: "var(--space-8)" }}>Hand-drawn vectors, for comparison</h1>
      <div className="pc-row">
        {DRAWN.map((d) => (
          <div className="pc-card" key={d.key}>
            <div className="pi-big">
              <d.Icon size={168} />
            </div>
            <h2>{d.name}</h2>
            <p>{d.idea}</p>
          </div>
        ))}
      </div>

      <h1 style={{ marginTop: "var(--space-8)" }}>Names</h1>
      <div className="pc-row">
        {NAMES.map((n) => (
          <div className="pc-card" key={n.name}>
            <h2>{n.name}</h2>
            <p>{n.why}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
