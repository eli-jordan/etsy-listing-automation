// Direction C: one question at a time across the whole batch. Images for all ten, then the words
// for all ten, then the setup for all ten; the seller marks what is wrong and passes the rest.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import {
  BATCH,
  BATCH_SETUP,
  changedSetup,
  DESCRIPTIONS,
  GARMENTS,
  PRICES,
  type Setup,
} from "./_fixtures";
import { Picture, useReview, Words } from "./_parts";

export const meta = {
  title: "C · One question at a time · v1",
  viewport: "laptop",
  description:
    "Round 1. Three passes over the whole batch: images, then words, then setup. Mark what is wrong, pass the rest.",
};

const PASSES = ["Images", "Titles and leads", "Setup"] as const;
const SETUP_ROWS: [keyof Setup, string, Record<string, string>][] = [
  ["garment", "Garment", GARMENTS],
  ["pricing", "Pricing plan", PRICES],
  ["description", "Description", DESCRIPTIONS],
];

export function Passes({ start = 0 }: { start?: number }) {
  const { listings, patch } = useReview([]);
  const [pass, setPass] = useState(start);
  const [flags, setFlags] = useState(() => new Set<string>());
  const flag = (id: string) =>
    setFlags((was) => {
      const now = new Set(was);
      if (!now.delete(id)) now.add(id);
      return now;
    });
  const next = ["Next: titles and leads", "Next: setup", "Approve the batch"][pass];
  return (
    <div className="br c">
      <header className="c-top">
        <button type="button" className="btn-quiet" data-goto="batch-create-lofi/batch-summary">
          <ArrowLeftIcon /> {BATCH.label}
        </button>
        <ol className="c-steps">
          {PASSES.map((p, i) => (
            <li key={p}>
              <button
                type="button"
                className={i === pass ? "is-now" : i < pass ? "is-done" : ""}
                aria-current={i === pass ? "step" : undefined}
                onClick={() => setPass(i)}
              >
                {i < pass && <CheckIcon weight="bold" />} {p}
              </button>
            </li>
          ))}
        </ol>
        <span className="a-count">{listings.length} listings</span>
      </header>
      <main className="c-main">
        {pass === 0 && (
          <ul className="c-rows">
            {listings.map((l) => (
              <li key={l.id}>
                {l.media.map((m, i) => {
                  const id = `${l.id}/${m.id}`;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`br-pic ${i === 0 ? "is-hero" : ""} ${flags.has(id) ? "is-flagged" : ""}`}
                      aria-pressed={flags.has(id)}
                      onClick={() => flag(id)}
                    >
                      <Picture media={m} label={false} />
                      {flags.has(id) && (
                        <span className="c-flag">
                          <FlagIcon weight="fill" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </li>
            ))}
          </ul>
        )}
        {pass === 1 && (
          <ul className="c-words">
            {listings.map((l) => (
              <li key={l.id}>
                <span className="br-pic">
                  <Picture media={l.media[0]} label={false} />
                </span>
                <Words label="Title" className="is-title" value={l.title} max={140} onChange={(title) => patch(l.id, { title })} />
                <Words label="Description lead" value={l.lead} onChange={(lead) => patch(l.id, { lead })} />
              </li>
            ))}
          </ul>
        )}
        {pass === 2 && (
          <div className="c-setup">
            {SETUP_ROWS.map(([key, label, about]) => {
              const odd = listings.filter((l) => changedSetup(l).includes(key));
              return (
                <section key={key}>
                  <h2>{label}</h2>
                  <p className="c-setup__value">
                    <b>{BATCH_SETUP[key]}</b> {about[BATCH_SETUP[key]]}
                  </p>
                  {odd.length === 0 ? (
                    <p className="c-ok">
                      <CheckIcon weight="bold" /> All {listings.length} listings
                    </p>
                  ) : (
                    odd.map((l) => (
                      <p key={l.id} className="b-odd">
                        <img src={l.media[0].src} alt="" />
                        <WarningIcon weight="fill" /> {l.id} uses {l.setup[key]}, {about[l.setup[key]]}.{" "}
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() => patch(l.id, { setup: { ...l.setup, [key]: BATCH_SETUP[key] } })}
                        >
                          Use {BATCH_SETUP[key]}
                        </button>
                      </p>
                    ))
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
      <footer className="c-foot">
        <span>
          {pass === 0
            ? flags.size === 0
              ? "Click any image that looks wrong."
              : `${flags.size} ${flags.size === 1 ? "image" : "images"} marked to fix.`
            : pass === 1
              ? "Click a title or lead to change it."
              : "Anything that differs from the listing template is shown here."}
        </span>
        <button type="button" className="btn btn-primary" onClick={() => setPass(Math.min(pass + 1, 2))}>
          {next} <ArrowRightIcon weight="bold" />
        </button>
      </footer>
    </div>
  );
}

export default function Frame() {
  return <Passes />;
}
