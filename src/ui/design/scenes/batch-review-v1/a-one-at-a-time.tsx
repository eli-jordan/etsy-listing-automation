// Direction A: one listing fills the window. Every image at once on the left, the words and the
// setup on the right, one button that approves and brings up the next listing.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { useState } from "react";
import { BATCH, BATCH_SETUP, NOW_AT } from "./_fixtures";
import { LargeView, Picture, SetupCheck, Tags, useFit, useKeys, useReview, Words } from "./_parts";

export const meta = {
  title: "A · One at a time · v1",
  viewport: "laptop",
  description:
    "Round 1. One listing fills the window: every image at once, words beside them, Approve brings the next.",
};

export default function OneAtATime() {
  const { listings, done, patch, review } = useReview();
  const [at, setAt] = useState(NOW_AT);
  const [large, setLarge] = useState<number | null>(null);
  const listing = listings[at];
  const fit = useFit(listing.media.length, 8);
  const go = (to: number) => {
    setLarge(null);
    setAt((to + listings.length) % listings.length);
  };
  const approve = () => {
    review(listing.id, true);
    const next = listings.findIndex((l, i) => i !== at && !done.has(l.id) && i > at);
    go(next === -1 ? at : next);
  };
  const step = (by: number) =>
    large === null
      ? go(at + by)
      : setLarge((large + by + listing.media.length) % listing.media.length);
  useKeys({
    Enter: approve,
    ArrowRight: () => step(1),
    ArrowLeft: () => step(-1),
    Escape: () => setLarge(null),
    " ": () => setLarge(large === null ? 0 : null),
  });
  return (
    <div className="br a">
      <header className="a-top">
        <button type="button" className="btn-quiet" data-goto="batch-create-lofi/batch-summary">
          <ArrowLeftIcon /> {BATCH.label}
        </button>
        <nav className="a-strip" aria-label="Listings in this batch">
          {listings.map((l, i) => (
            <button
              key={l.id}
              type="button"
              className={`a-strip__one ${i === at ? "is-now" : ""} ${done.has(l.id) ? "is-done" : ""}`}
              aria-label={`${l.id}${done.has(l.id) ? ", approved" : ""}`}
              aria-current={i === at || undefined}
              onClick={() => go(i)}
            >
              <img src={l.media[0].src} alt="" />
              {done.has(l.id) && (
                <span>
                  <CheckIcon weight="bold" />
                </span>
              )}
            </button>
          ))}
        </nav>
        <span className="a-count">
          <b>{done.size}</b> of {listings.length} approved
        </span>
      </header>
      <main className="a-main">
        <section className="a-images" aria-label="Images" ref={fit.ref}>
          <div
            className="a-grid"
            style={{
              gridTemplateColumns: `repeat(${fit.cols}, ${fit.size}px)`,
              gridAutoRows: `${fit.size}px`,
            }}
          >
            {listing.media.map((m, i) => (
              <button
                key={m.id}
                type="button"
                className={i === 0 ? "br-pic is-hero" : "br-pic"}
                onClick={() => setLarge(i)}
              >
                <Picture media={m} label={i === 0 || fit.size > 90} />
              </button>
            ))}
          </div>
          {large !== null && (
            <LargeView media={listing.media} at={large} onStep={setLarge} onClose={() => setLarge(null)} />
          )}
        </section>
        <aside className="a-side">
          <div className="a-side__scroll">
            <Words
              label="Title"
              className="is-title"
              value={listing.title}
              max={140}
              onChange={(title) => patch(listing.id, { title })}
            />
            <Words
              label="Description lead"
              value={listing.lead}
              onChange={(lead) => patch(listing.id, { lead })}
            />
            <SetupCheck
              setup={listing.setup}
              onFix={(k) => patch(listing.id, { setup: { ...listing.setup, [k]: BATCH_SETUP[k] } })}
            />
            <Tags key={listing.id} tags={listing.tags} />
          </div>
          <div className="a-act">
            <button type="button" className="btn btn-primary a-approve" onClick={approve}>
              <CheckIcon weight="bold" /> Approve and next <kbd>↵</kbd>
            </button>
            <div className="a-act__more">
              <button type="button" className="btn-quiet" onClick={() => go(at + 1)}>
                Skip for now
              </button>
              <button type="button" className="btn-quiet" data-goto="batch-create-lofi/listing-from-batch">
                Open in editor
              </button>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
