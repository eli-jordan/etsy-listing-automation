export const meta = {
  title: "Fable: point to look, click to mark",
  viewport: "laptop",
  description:
    "The whole Etsy gallery as one sheet beside the search card; pointing shows an image large, a click marks it, Enter approves.",
};

import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowElbowDownLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowElbowDownLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useState } from "react";
import { at, BATCH, BATCH_SETUP, CHOICES, LISTINGS, REVIEWED, type Media } from "../batch-review-v2/_fixtures";
import "../../../src/tailwind.css";
import "./_fable.css";

type Status = "approved" | "aside";
const REASONS = ["Too low", "Too big", "Hard to read"];

const label = (m: Media, i: number) =>
  i === 0 ? "First image" : m.kind === "colour" ? (m.colour ?? m.name) : m.name;
const detail = (m: Media, i: number) => (i === 0 || m.kind === "photo" || m.kind === "video" ? m.colour : null);

export default function Fable() {
  const [index, setIndex] = useState(at("after-rain"));
  const [status, setStatus] = useState<Record<string, Status>>(
    Object.fromEntries(REVIEWED.map((id) => [id, "approved" as Status])),
  );
  // listing id -> media id -> reason ("" when marked without one)
  const [marks, setMarks] = useState<Record<string, Record<string, string>>>({});
  const [pricing, setPricing] = useState<Record<string, string>>({});
  const [shown, setShown] = useState(0);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [done, setDone] = useState(false);

  const listing = LISTINGS[index];
  const media = listing.media;
  const stage = media[Math.min(shown, media.length - 1)];
  const stageAt = media.indexOf(stage);
  const marked = marks[listing.id] ?? {};
  const markedIds = Object.keys(marked);
  const priceDiffers = listing.setup.pricing !== BATCH_SETUP.pricing;
  const pricePicked = pricing[listing.id];
  const blocked = priceDiffers && !pricePicked && markedIds.length === 0;
  const approved = Object.values(status).filter((s) => s === "approved").length;
  const aside = Object.values(status).filter((s) => s === "aside").length;

  const go = (i: number) => {
    setIndex((i + LISTINGS.length) % LISTINGS.length);
    setShown(0);
    setTagsOpen(false);
    setDone(false);
  };

  const toggleMark = (id: string) =>
    setMarks((all) => {
      const mine = { ...(all[listing.id] ?? {}) };
      if (id in mine) delete mine[id];
      else mine[id] = "";
      return { ...all, [listing.id]: mine };
    });

  const setReason = (id: string, reason: string) =>
    setMarks((all) => ({
      ...all,
      [listing.id]: { ...(all[listing.id] ?? {}), [id]: marked[id] === reason ? "" : reason },
    }));

  const decide = () => {
    if (blocked) return;
    const next = { ...status, [listing.id]: (markedIds.length ? "aside" : "approved") as Status };
    setStatus(next);
    const order = LISTINGS.map((_, i) => (index + 1 + i) % LISTINGS.length);
    const target = order.find((i) => !next[LISTINGS[i].id]);
    if (target === undefined) setDone(true);
    else go(target);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.isContentEditable) {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          el.blur();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Enter") {
        e.preventDefault();
        decide();
      } else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else if (e.key === "f" || e.key === "F") toggleMark(stage.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const batchPrice = CHOICES[BATCH_SETUP.pricing];
  const ownPrice = CHOICES[listing.setup.pricing];
  const rows = Math.ceil(media.length / 5);

  return (
    <div className="fable">
      <header className="fable-top">
        <button className="fable-back" aria-label="Back to the batch">
          <ArrowLeftIcon size={18} />
        </button>
        <div className="fable-batch">
          <h1>{BATCH.label}</h1>
          <p>
            {CHOICES[BATCH_SETUP.garment].name}
            <i />
            {batchPrice.about}
            <i />
            {CHOICES[BATCH_SETUP.description].name}
          </p>
        </div>

        <nav className="fable-strip" aria-label="Listings">
          {LISTINGS.map((l, i) => {
            const s = status[l.id];
            const warn = !s && l.setup.pricing !== BATCH_SETUP.pricing && !pricing[l.id];
            return (
              <button
                key={l.id}
                className="fable-chip"
                data-id={l.id}
                data-state={s ?? "todo"}
                aria-current={i === index && !done}
                title={l.name}
                onClick={() => go(i)}
              >
                <img src={l.media[0].src} alt={l.name} />
                {s === "approved" && (
                  <b className="fable-dot is-ok">
                    <CheckIcon size={9} weight="bold" />
                  </b>
                )}
                {s === "aside" && (
                  <b className="fable-dot is-fix">
                    <FlagIcon size={9} weight="fill" />
                  </b>
                )}
                {warn && <b className="fable-dot is-warn">!</b>}
              </button>
            );
          })}
        </nav>
        <p className="fable-count">
          <strong>{approved}</strong> of {LISTINGS.length} approved
          {aside > 0 && <span>, {aside} to fix</span>}
        </p>
      </header>

      {done ? (
        <main className="fable-done">
          <h2>{aside ? `${approved} approved, ${aside} to fix` : `All ${approved} approved`}</h2>
          <p>{aside ? "The marked images are waiting in the batch." : "Ready to deploy from the batch."}</p>
          <button className="fable-go">Back to the batch</button>
        </main>
      ) : (
        <main className="fable-body" key={listing.id}>
          <section className="fable-card">
            <div className="fable-stage" data-marked={stage.id in marked} data-kind={stage.kind}>
              <img src={stage.src} alt={stage.name} />
              {stage.kind === "video" && (
                <span className="fable-play">
                  <PlayIcon size={26} weight="fill" />
                </span>
              )}
              <span className="fable-what">
                <strong>{label(stage, stageAt)}</strong>
                {detail(stage, stageAt) && <em>{detail(stage, stageAt)}</em>}
                <small>
                  {stageAt + 1} of {media.length}
                </small>
              </span>
              {stage.id in marked && (
                <div className="fable-why">
                  <FlagIcon size={15} weight="fill" />
                  {REASONS.map((r) => (
                    <button
                      key={r}
                      data-reason={r}
                      aria-pressed={marked[stage.id] === r}
                      onClick={() => setReason(stage.id, r)}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <h2
              className="fable-title"
              contentEditable
              suppressContentEditableWarning
              spellCheck={false}
              aria-label="Title"
            >
              {listing.title}
            </h2>
            <p className="fable-lead" contentEditable suppressContentEditableWarning spellCheck={false} aria-label="Description lead">
              {listing.lead}
            </p>

            <div className="fable-tags" data-open={tagsOpen}>
              <button onClick={() => setTagsOpen((o) => !o)}>
                {listing.tags.length} tags <CaretDownIcon size={12} weight="bold" />
              </button>
              <span>{listing.title.length} of 140 letters in the title</span>
              {tagsOpen && (
                <ul>
                  {listing.tags.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="fable-side">
            <div className="fable-wallbox">
              <div className="fable-wall" style={{ ["--rows" as string]: rows }}>
                {media.map((m, i) => (
                  <button
                    key={m.id}
                    className="fable-tile"
                    data-id={m.id}
                    data-kind={m.kind}
                    data-shown={i === stageAt}
                    data-marked={m.id in marked}
                    aria-pressed={m.id in marked}
                    aria-label={`${label(m, i)}${m.colour ? `, ${m.colour}` : ""}`}
                    onMouseEnter={() => setShown(i)}
                    onFocus={() => setShown(i)}
                    onClick={() => toggleMark(m.id)}
                  >
                    <img src={m.src} alt="" />
                    {m.kind === "video" && (
                      <span className="fable-vid">
                        <PlayIcon size={11} weight="fill" />
                      </span>
                    )}
                    <span className="fable-flag">
                      <FlagIcon size={14} weight="fill" />
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {priceDiffers && markedIds.length === 0 && (
              <div className="fable-price" data-picked={!!pricePicked}>
                <WarningIcon size={18} weight="fill" />
                {pricePicked ? (
                  <>
                    <p>
                      <strong>{CHOICES[pricePicked].about}</strong> {CHOICES[pricePicked].name.toLowerCase()}
                    </p>
                    <button className="fable-link" onClick={() => setPricing(({ [listing.id]: _, ...rest }) => rest)}>
                      Change
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      <strong>Priced {ownPrice.about}</strong> {ownPrice.name.toLowerCase()}. The other{" "}
                      {LISTINGS.length - 1} are {batchPrice.about}.
                    </p>
                    <button
                      className="fable-pick"
                      data-pick="batch"
                      onClick={() => setPricing((p) => ({ ...p, [listing.id]: BATCH_SETUP.pricing }))}
                    >
                      Match the batch
                    </button>
                    <button
                      className="fable-pick"
                      data-pick="keep"
                      onClick={() => setPricing((p) => ({ ...p, [listing.id]: listing.setup.pricing }))}
                    >
                      Keep {ownPrice.name.toLowerCase()}
                    </button>
                  </>
                )}
              </div>
            )}

            <footer className="fable-foot">
              <p className="fable-note">
                {markedIds.length > 0 && (
                  <>
                    <FlagIcon size={15} weight="fill" />
                    <span>
                      {media
                        .filter((m) => m.id in marked)
                        .map((m) => {
                          const what = `${label(m, media.indexOf(m))}${detail(m, media.indexOf(m)) ? `, ${detail(m, media.indexOf(m))?.toLowerCase()}` : ""}`;
                          return marked[m.id] ? `${what}: ${marked[m.id].toLowerCase()}` : what;
                        })
                        .join(" · ")}
                    </span>
                  </>
                )}
              </p>
              <button className="fable-link" onClick={() => go(index + 1)}>
                Skip
              </button>
              <button
                className="fable-go"
                data-tone={markedIds.length ? "fix" : "ok"}
                disabled={blocked}
                onClick={decide}
              >
                {blocked ? (
                  "Pick a price"
                ) : markedIds.length ? (
                  <>
                    Set aside, {markedIds.length} to fix
                    <kbd>
                      <ArrowElbowDownLeftIcon size={13} weight="bold" />
                    </kbd>
                  </>
                ) : (
                  <>
                    <CheckIcon size={17} weight="bold" />
                    Approve and next
                    <kbd>
                      <ArrowElbowDownLeftIcon size={13} weight="bold" />
                    </kbd>
                  </>
                )}
              </button>
            </footer>
          </section>
        </main>
      )}
    </div>
  );
}
