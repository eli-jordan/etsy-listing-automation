import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { DesktopApp, PinFacts, PinImage, ReasonTag, StripToggle, TypeTag, Variants } from "../../components/_pinterest";
import { WEEK } from "../../components/_pinterestData";
import { WEEK_C } from "./_grid";
import "./_c.css";

export const meta = {
  title: "C · Desktop",
  viewport: "laptop",
  description: "Direction C on a laptop: the week as a four-column Pinterest preview, ticked by default, with the selected pin's details in a side panel.",
};

const SEL = WEEK_C[3]!;

export default function Frame() {
  return (
    <DesktopApp>
      <div className="page-head">
        <h1 className="page-head__title">Next week on Pinterest</h1>
        <span className="page-head__meta">{WEEK} · 6 of 7 ticked · Saturday left out</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-primary" data-goto="pinterest-c-grid/after">
            <CheckIcon weight="bold" aria-hidden="true" />
            Approve 6 pins
          </button>
        </div>
      </div>
      <div className="pp-split">
        <div>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <div className="pc-boards chips" style={{ margin: 0, padding: 0, flex: 1 }}>
              <button type="button" className="chip chip--on">All 7</button>
              <button type="button" className="chip">New Years Eve Shirts · 6</button>
              <button type="button" className="chip">Funny DevOps Shirts · 1</button>
            </div>
            <div style={{ width: 260 }}>
              <StripToggle />
            </div>
          </div>
          <div className="pcd-grid">
            {[0, 1, 2, 3].map((col) => (
              <div key={col} className="pcd-col">
                {WEEK_C.filter((_, i) => i % 4 === col).map((p) => {
                  const out = p.status === "skipped";
                  return (
                    <div key={p.id} className={["pc-tile", out && "is-out", p.id === SEL.id && "pcd-sel"].filter(Boolean).join(" ")}>
                      <div className="pc-imgwrap">
                        <PinImage pin={p} badge={false} />
                        <span className="pc-over">
                          {p.type === "video" && <PlayIcon weight="fill" aria-label="Video" />}
                          {out ? `${p.day} · left out` : `${p.day} ${p.date}`}
                        </span>
                        <button type="button" className="pc-tick" role="checkbox" aria-checked={!out} aria-label={`Post ${p.day}'s pin`}>
                          {!out && <CheckIcon weight="bold" aria-hidden="true" />}
                        </button>
                      </div>
                      <p className="pc-tile__title">{p.titles[p.pick]}</p>
                      <p className="pc-tile__sub">{p.board}</p>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <aside className="pp-panel" aria-label={`${SEL.day} pin`}>
          <div className="pp-panel__top">
            <PinImage pin={SEL} />
            <div>
              <h2 className="pp-panel__title">Thursday</h2>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <TypeTag type={SEL.type} />
                <ReasonTag pin={SEL} />
              </div>
              <PinFacts pin={SEL} compact />
            </div>
          </div>
          <div className="pp-actions">
            <button type="button" className="pp-action">
              <ArrowsClockwiseIcon aria-hidden="true" />
              New scene
            </button>
            <button type="button" className="pp-action">
              <PencilSimpleIcon aria-hidden="true" />
              Edit text
            </button>
          </div>
          <Variants pin={SEL} />
        </aside>
      </div>
    </DesktopApp>
  );
}
