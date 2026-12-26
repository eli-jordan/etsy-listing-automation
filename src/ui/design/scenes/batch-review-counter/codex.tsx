export const meta = {
  title: "Codex: Compare the prints",
  viewport: "laptop",
  description: "Scan matching views together and set aside exceptions.",
};
import { useState } from "react";
import { MagnifyingGlassPlus } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { Flag } from "@phosphor-icons/react/dist/csr/Flag";
import { Check } from "@phosphor-icons/react/dist/csr/Check";
import { LISTINGS, BATCH, BATCH_SETUP, CHOICES, REVIEWED, at } from "../batch-review-v2/_fixtures";
import "../../../src/tailwind.css";
import "./_codex.css";

export default function Review() {
  const [i, go] = useState(at("after-rain")),
    [done, setDone] = useState(REVIEWED),
    [flags, setFlags] = useState<string[]>([]),
    [price, setPrice] = useState(""),
    [zoom, setZoom] = useState(false),
    [open, show] = useState(-1);
  const l = LISTINGS[i],
    approved = done.includes(l.id),
    key = (j: number) => l.id + "/" + j;
  const held = (id: string) => flags.some((f) => f.startsWith(id + "/"));
  const diff = l.setup.pricing !== BATCH_SETUP.pricing,
    plan = CHOICES[diff && price ? price : l.setup.pricing];
  const media = [
    ...l.media.filter((m) => m.kind === "colour"),
    ...l.media.filter((m) => m.kind === "photo"),
    l.media[1],
    ...l.media.filter((m) => m.kind === "card"),
  ];
  const m = media[open],
    flagged = flags.includes(key(open));
  function next(list = done) {
    const order = LISTINGS.map((_, n) => (i + n + 1) % LISTINGS.length);
    go(
      order.find((n) => !list.includes(LISTINGS[n].id) && !held(LISTINGS[n].id)) ??
        order.find((n) => held(LISTINGS[n].id)) ??
        i,
    );
  }
  function undo() {
    setDone(done.filter((id) => id !== l.id));
  }
  return (
    <div className="codex">
      <header>
        <strong>{BATCH.label}</strong>
        <nav>
          {LISTINGS.map((x, n) => (
            <button
              data-held={held(x.id)}
              key={x.id}
              title={x.name}
              aria-current={i === n}
              onClick={() => go(n)}
            >
              {done.includes(x.id) ? (
                <Check weight="bold" />
              ) : held(x.id) ? (
                <Flag weight="fill" />
              ) : (
                n + 1
              )}
            </button>
          ))}
        </nav>
        <span>
          {done.length} of {LISTINGS.length} approved
        </span>
      </header>
      <main>
        <section>
          <div className="codex-row">
            <h1>{l.name}</h1>
            <button className="btn btn-secondary btn-sm" onClick={() => setZoom(!zoom)}>
              <MagnifyingGlassPlus size={18} />
              {zoom ? "Full photos" : "Compare prints"}
            </button>
          </div>
          <div
            className="codex-grid"
            data-zoom={zoom}
            style={{ gridTemplateRows: "repeat(" + media.length / 5 + ",minmax(0,1fr))" }}
          >
            {media.map((x, j) => (
              <button className="codex-tile" key={x.id} title={x.name} onClick={() => show(j)}>
                <img src={x.src} alt={x.name} data-kind={x.kind} />
                {x.kind === "colour" && (
                  <span>
                    {j === 0 ? "Cover · " : ""}
                    {x.colour}
                  </span>
                )}
                {x.kind === "video" && <span>▶ Video</span>}
                {flags.includes(key(j)) && (
                  <b>
                    <Flag weight="fill" />
                  </b>
                )}
              </button>
            ))}
          </div>
        </section>
        <aside key={i}>
          <small>Title</small>
          <h2>{l.title}</h2>
          <small>Description lead</small>
          <p>{l.lead}</p>
          <details>
            <summary>Tags ({l.tags.length})</summary>
            {l.tags.join(" · ")}
          </details>
          <div className="codex-info">
            {diff && !price ? (
              <div className="codex-price">
                <strong>Different pricing plan</strong>
                <p>
                  {plan.name} · {plan.about}
                  <br />
                  Batch · {CHOICES[BATCH_SETUP.pricing].about}
                </p>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPrice(BATCH_SETUP.pricing)}
                >
                  Use batch price
                </button>{" "}
                <button className="btn btn-ghost btn-sm" onClick={() => setPrice(l.setup.pricing)}>
                  Keep sale
                </button>
              </div>
            ) : (
              <>
                <strong>
                  <Check />{" "}
                  {plan === CHOICES[BATCH_SETUP.pricing] ? "Matches batch" : "Sale price confirmed"}
                </strong>
                <div>
                  Pricing{" "}
                  <b>
                    {plan.name} · {plan.about}
                  </b>
                </div>
              </>
            )}
            <div>
              Garment <b>{CHOICES[l.setup.garment].name}</b>
            </div>
            <div>
              Description <b>{CHOICES[l.setup.description].name}</b>
            </div>
          </div>
          {done.length === LISTINGS.length ? (
            <strong>All approved · Ready to deploy</strong>
          ) : approved ? (
            <button className="btn btn-secondary" onClick={undo}>
              Undo approval
            </button>
          ) : held(l.id) ? (
            <button className="btn btn-secondary" onClick={() => next()}>
              Set aside and next
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={diff && !price}
              onClick={() => {
                const d = [...done, l.id];
                setDone(d);
                next(d);
              }}
            >
              <Check size={20} />
              Approve and next
            </button>
          )}
        </aside>
      </main>
      {m && (
        <dialog
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onCancel={() => show(-1)}
        >
          <img src={m.src} alt={m.name} />
          <div className="codex-row">
            {m.name} {m.colour}
            <button
              className="btn btn-secondary"
              onClick={() => {
                undo();
                setFlags(flagged ? flags.filter((f) => f !== key(open)) : [...flags, key(open)]);
                show(-1);
              }}
            >
              <Flag />
              {flagged ? "Remove flag" : "Flag image"}
            </button>
            <button className="btn btn-primary" onClick={() => show(-1)}>
              Close
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
