// Direction B: the whole batch on one page. Each listing is a band with its words on the left and
// all its images beside them; the setup is checked once, above the list.
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import { Shell } from "../batches-index-lofi/_Shell";
import { BATCH, BATCH_SETUP, changedSetup, PRICES, type Listing } from "./_fixtures";
import { LargeView, Picture, Tags, useKeys, useReview, Words } from "./_parts";

export const meta = {
  title: "B · Contact sheet · v1",
  viewport: "laptop",
  description:
    "Round 1. The whole batch on one scrolling page: a band per listing with its words and every image.",
};

export default function ContactSheet() {
  const { listings, done, patch, review } = useReview();
  const [open, setOpen] = useState<{ id: string; at: number } | null>(null);
  const opened = open && listings.find((l) => l.id === open.id);
  const odd = listings.filter((l) => changedSetup(l).length > 0);
  useKeys({ Escape: () => setOpen(null) });
  const band = (l: Listing) => {
    const ok = done.has(l.id);
    const wrong = changedSetup(l);
    return (
      <li key={l.id} className={ok ? "b-band is-done" : "b-band"} id={l.id}>
        <div className="b-words">
          <Words label="Title" className="is-title" value={l.title} onChange={(title) => patch(l.id, { title })} />
          <Words label="Description lead" value={l.lead} onChange={(lead) => patch(l.id, { lead })} />
          {wrong.map((k) => (
            <p key={k} className="b-odd">
              <WarningIcon weight="fill" /> Priced with {l.setup[k]}.{" "}
              <button
                type="button"
                className="btn-link"
                onClick={() => patch(l.id, { setup: { ...l.setup, [k]: BATCH_SETUP[k] } })}
              >
                Use {BATCH_SETUP[k]}
              </button>
            </p>
          ))}
          <div className="b-act">
            <button
              type="button"
              className={ok ? "btn btn-secondary btn-sm" : "btn btn-primary btn-sm"}
              onClick={() => review(l.id, !ok)}
            >
              <CheckIcon weight="bold" /> {ok ? "Approved" : "Approve"}
            </button>
            <Tags tags={l.tags} />
          </div>
        </div>
        <div className="b-pics">
          {l.media.map((m, i) => (
            <button
              key={m.id}
              type="button"
              className={i === 0 ? "br-pic is-hero" : "br-pic"}
              onClick={() => setOpen({ id: l.id, at: i })}
            >
              <Picture media={m} label={i === 0} />
            </button>
          ))}
        </div>
      </li>
    );
  };
  return (
    <Shell home="batch-review-v1/b-contact-sheet" styled>
      <div className="br b">
        <div className="page-head">
          <span className="page-head__crumb" data-goto="batches-index-lofi/d-table-styled">
            Batches
          </span>
          <span className="page-head__sep">/</span>
          <h1 className="page-head__title">{BATCH.label}</h1>
          <span className="page-head__meta">
            {done.size} of {listings.length} approved
          </span>
        </div>
        <section className="b-setup" aria-label="Setup">
          <CheckIcon weight="bold" />
          <span>
            <b>{listings.length - odd.length} of {listings.length}</b> use{" "}
            <b>{BATCH_SETUP.garment}</b>, <b>{BATCH_SETUP.pricing}</b> ({PRICES[BATCH_SETUP.pricing]}) and{" "}
            <b>{BATCH_SETUP.description}</b>.
          </span>
          {odd.length > 0 && (
            <a className="btn-link" href={`#${odd[0].id}`}>
              Show the {odd.length} that {odd.length === 1 ? "doesn't" : "don't"}
            </a>
          )}
        </section>
        <ul className="b-list">{listings.filter((l) => !done.has(l.id)).map(band)}</ul>
        <h2 className="b-done">Approved</h2>
        <ul className="b-list">{listings.filter((l) => done.has(l.id)).map(band)}</ul>
        {opened && open && (
          <div className="b-over">
            <LargeView
              media={opened.media}
              at={open.at}
              onStep={(at) => setOpen({ id: opened.id, at })}
              onClose={() => setOpen(null)}
            />
          </div>
        )}
      </div>
    </Shell>
  );
}
