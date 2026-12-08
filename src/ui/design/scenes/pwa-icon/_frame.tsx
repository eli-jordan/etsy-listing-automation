// One direction on a phone: the Home Screen at true size, then the icon big with its
// name, the idea, and the small sizes iOS also uses.
import { HomeScreen } from "./_home";
import { direction } from "./_icons";

export function DirectionFrame({ dkey }: { dkey: string }) {
  const d = direction(dkey);
  return (
    <div className="pi-frame">
      <HomeScreen icon={<d.Icon size={64} />} name={d.name} />
      <section className="pi-sheet">
        <div className="pi-big">
          <d.Icon size={120} />
        </div>
        <div>
          <h1 className="pi-name">{d.name}</h1>
          <p className="pi-full">{d.source === "Kittl" ? "Generated in Kittl" : "Drawn as a vector"}</p>
        </div>
        <p className="pi-idea">{d.idea}</p>
        {d.why !== "" && <p className="pi-why">{d.why}</p>}
        <div className="pi-small">
          {[40, 29, 20].map((px) => (
            <figure key={px}>
              <div className="pi-chip" style={{ width: px, height: px, borderRadius: px * 0.225 }}>
                <d.Icon size={px} />
              </div>
              <figcaption>{px}px</figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}
