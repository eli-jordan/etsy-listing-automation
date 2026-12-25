import { ArrowLeft } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { Check } from "@phosphor-icons/react/dist/csr/Check";
import { Flag } from "@phosphor-icons/react/dist/csr/Flag";
import { MagnifyingGlassPlus } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { Play } from "@phosphor-icons/react/dist/csr/Play";
import { Warning } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import "../../../src/tailwind.css";
import "./_sonnet.css";
import { at, BATCH, BATCH_SETUP, CHOICES, LISTINGS, REVIEWED, type Media } from "../batch-review-v2/_fixtures";

export const meta = {
  title: "Sonnet: a light table you never have to open",
  viewport: "laptop",
  description: "Same-size shirts in fixed places, hover to look closer, click to mark one wrong, and one key to see every print.",
};

/** Where the closer look sits: beside the tile it came from, never on top of it. */
type Peek = { id: string; left: number; size: number };
const range = (key: string) => CHOICES[key].about.replace(" to ", " – ");

export default function Sonnet() {
  const [index, setIndex] = useState(at("after-rain"));
  const [approved, setApproved] = useState(() => new Set(REVIEWED));
  const [flags, setFlags] = useState<Record<string, string[]>>({});
  const [pricing, setPricing] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [prints, setPrints] = useState(false);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [tags, setTags] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const listing = LISTINGS[index];
  const bad = flags[listing.id] ?? [];
  const price = pricing[listing.id];
  const differs = listing.setup.pricing !== BATCH_SETUP.pricing;
  const needsPrice = differs && !price;
  const isApproved = approved.has(listing.id);

  const [hero] = listing.media;
  const worn = listing.media.filter((m) => m.kind === "photo" || m.kind === "video");
  const colours = listing.media.filter((m) => m.kind === "colour");
  const cards = listing.media.filter((m) => m.kind === "card");
  const order = [hero, ...worn, ...colours.slice(1), ...cards];
  const shown = peek ? order.find((m) => m.id === peek.id) : undefined;

  const waiting = LISTINGS.filter((l) => !approved.has(l.id) && !flags[l.id]?.length);
  const toFix = LISTINGS.filter((l) => flags[l.id]?.length).length;
  const done = waiting.length === 0;

  const go = (i: number) => {
    window.clearTimeout(timer.current);
    setPeek(null);
    setTags(false);
    setIndex((i + LISTINGS.length) % LISTINGS.length);
  };
  const nextOpen = (ok: Set<string>) => {
    for (let n = 1; n < LISTINGS.length; n++) {
      const i = (index + n) % LISTINGS.length;
      if (!ok.has(LISTINGS[i].id) && !flags[LISTINGS[i].id]?.length) return i;
    }
    return index;
  };
  const approve = () => {
    if (bad.length || isApproved) return go(nextOpen(approved));
    if (needsPrice) return;
    const ok = new Set(approved).add(listing.id);
    setApproved(ok);
    go(nextOpen(ok));
  };
  const flag = (id: string) => {
    setFlags((f) => {
      const have = f[listing.id] ?? [];
      return { ...f, [listing.id]: have.includes(id) ? have.filter((x) => x !== id) : [...have, id] };
    });
    setApproved((a) => {
      const next = new Set(a);
      next.delete(listing.id);
      return next;
    });
  };
  const look = (id: string, el: Element, delay: number) => {
    window.clearTimeout(timer.current);
    const r = el.getBoundingClientRect();
    const before = r.left - 40;
    const after = window.innerWidth - r.right - 40;
    const size = Math.min(window.innerHeight - 96, Math.max(before, after));
    const left = after >= before ? r.right + 16 : r.left - 16 - size;
    timer.current = window.setTimeout(() => setPeek({ id, left, size }), peek ? 0 : delay);
  };
  const leave = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPeek(null), 80);
  };
  const walk = (step: number) => {
    const i = peek ? order.findIndex((m) => m.id === peek.id) : step > 0 ? -1 : 0;
    const m = order[(i + step + order.length) % order.length];
    const el = document.querySelector(`[data-media="${m.id}"]`);
    if (el) look(m.id, el, 0);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.isContentEditable) {
        if (e.key === "Escape" || e.key === "Enter") {
          e.preventDefault();
          t.blur();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Enter" && t.tagName === "BUTTON") return;
      const act: Record<string, () => void> = {
        Enter: approve,
        ArrowDown: () => go(index + 1),
        ArrowUp: () => go(index - 1),
        ArrowRight: () => walk(1),
        ArrowLeft: () => walk(-1),
        Escape: () => setPeek(null),
        z: () => setPrints((p) => !p),
        f: () => peek && flag(peek.id),
      };
      const run = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (run) {
        e.preventDefault();
        if (!(e.repeat && e.key === "Enter")) run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const tile = (m: Media, className = "", label?: string) => (
    <button
      key={`${className}-${m.id}`}
      className={`sonnet-tile ${className}`}
      data-media={className === "sonnet-hero" || m.id !== hero.id ? m.id : undefined}
      data-bad={bad.includes(m.id) || undefined}
      data-peek={peek?.id === m.id || undefined}
      aria-label={`${m.name} ${m.colour ?? ""}`}
      aria-pressed={bad.includes(m.id)}
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={(e) => look(m.id, e.currentTarget, 260)}
      onMouseLeave={leave}
      onClick={() => flag(m.id)}
    >
      {/* The zoom centres on the print, which sits lower on the folded mockup than on the others. */}
      <img src={m.src} alt="" style={{ transformOrigin: m.id.startsWith("colour-folded") ? "50% 93%" : "50% 46%" }} />
      {label && <span className="sonnet-label">{label}</span>}
      {m.kind === "video" && (
        <span className="sonnet-label">
          <Play weight="fill" /> Video
        </span>
      )}
      <span className="sonnet-mark">
        <Flag weight={bad.includes(m.id) ? "fill" : "bold"} />
      </span>
    </button>
  );

  const text = (field: "title" | "lead") => edits[`${listing.id}.${field}`] ?? listing[field];
  const editable = (field: "title" | "lead") => (
    <div
      key={`${listing.id}.${field}`}
      className={`sonnet-${field}`}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      role="textbox"
      aria-label={field === "title" ? "Title" : "Description lead"}
      onBlur={(e) => {
        const value = e.currentTarget.textContent ?? "";
        setEdits((x) => ({ ...x, [`${listing.id}.${field}`]: value }));
      }}
    >
      {text(field)}
    </div>
  );

  const usedPrice = price ?? listing.setup.pricing;

  return (
    <div className="sonnet">
      <header className="sonnet-top">
        <button className="sonnet-back" aria-label="Back to the batch">
          <ArrowLeft />
        </button>
        <h1>{BATCH.label}</h1>
        <nav className="sonnet-strip" aria-label="Listings">
          {LISTINGS.map((l, i) => {
            const state = flags[l.id]?.length
              ? "bad"
              : approved.has(l.id)
                ? "ok"
                : l.setup.pricing !== BATCH_SETUP.pricing && !pricing[l.id]
                  ? "warn"
                  : "";
            return (
              <button key={l.id} className="sonnet-thumb" data-state={state} aria-current={i === index} aria-label={l.name} title={l.name} onMouseDown={(e) => e.preventDefault()} onClick={() => go(i)}>
                <img src={l.media[0].src} alt="" />
                {state && <span>{state === "ok" ? <Check weight="bold" /> : state === "bad" ? <Flag weight="fill" /> : <Warning weight="fill" />}</span>}
              </button>
            );
          })}
        </nav>
        <p className="sonnet-count">
          <b>{approved.size}</b> of {LISTINGS.length} approved{toFix > 0 && `, ${toFix} to fix`}
        </p>
      </header>

      <main className="sonnet-body">
        <section className="sonnet-table" data-prints={prints || undefined} style={{ "--cols": colours.length > 10 ? 7 : 5 } as CSSProperties}>
          <div className="sonnet-worn">
            {tile(hero, "sonnet-hero", "First image")}
            {worn.map((m) => tile(m))}
          </div>
          <div className="sonnet-bar">
            <h2>{colours.length} colours</h2>
            <button className="sonnet-zoom" aria-pressed={prints} onMouseDown={(e) => e.preventDefault()} onClick={() => setPrints(!prints)}>
              <MagnifyingGlassPlus /> Zoom the prints <kbd>Z</kbd>
            </button>
          </div>
          <div className="sonnet-colours">
            {colours.map((m) => tile(m, "sonnet-colour", m.colour ?? ""))}
          </div>
        </section>

        <aside className="sonnet-side">
          <div className="sonnet-words">
            {editable("title")}
            <p className="sonnet-len">{text("title").length} of 140</p>
            {editable("lead")}
            <button className="sonnet-tags" onMouseDown={(e) => e.preventDefault()} onClick={() => setTags(!tags)} aria-expanded={tags}>
              {listing.tags.length} tags
            </button>
            {tags && <p className="sonnet-taglist">{listing.tags.join(", ")}</p>}
          </div>

          <div className="sonnet-setup">
            <dl>
              <dt>Garment</dt>
              <dd>{CHOICES[listing.setup.garment].name}</dd>
              <dt>Description</dt>
              <dd>{CHOICES[listing.setup.description].name}</dd>
              {!differs && (
                <>
                  <dt>Price</dt>
                  <dd>{range(usedPrice)}</dd>
                </>
              )}
            </dl>
            {differs && (
              <div className="sonnet-price" role="group" aria-label="Price" data-open={needsPrice || undefined}>
                <p>
                  {needsPrice && <Warning weight="fill" />} {needsPrice ? "Price differs from the batch" : "Price"}
                </p>
                {[BATCH_SETUP.pricing, listing.setup.pricing].map((key) => (
                  <button key={key} aria-pressed={price === key} onMouseDown={(e) => e.preventDefault()} onClick={() => setPricing({ ...pricing, [listing.id]: key })}>
                    <b>{range(key)}</b>
                    <span>{key === BATCH_SETUP.pricing ? "Like the others" : CHOICES[key].name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="sonnet-cards">{cards.map((m) => tile(m))}</div>
          </div>

          <button className="sonnet-go" data-kind={bad.length ? "bad" : isApproved ? "ok" : undefined} disabled={needsPrice && !bad.length} onMouseDown={(e) => e.preventDefault()} onClick={done ? undefined : approve}>
            {done ? (
              toFix ? `Deploy ${approved.size}, fix ${toFix} later` : `Deploy ${approved.size} listings`
            ) : (
              <>
                {bad.length ? (
                  <>
                    <Flag weight="fill" /> Set aside, {bad.length} to fix
                  </>
                ) : needsPrice ? (
                  "Pick a price"
                ) : isApproved ? (
                  <>
                    <Check weight="bold" /> Approved, next
                  </>
                ) : (
                  "Approve"
                )}
                {!needsPrice && <kbd>Enter</kbd>}
              </>
            )}
          </button>
        </aside>
      </main>

      {shown && peek && (
        <figure className="sonnet-peek" style={{ left: peek.left, width: peek.size, height: peek.size }} data-bad={bad.includes(shown.id) || undefined}>
          <img src={shown.src} alt="" data-video={shown.kind === "video" || undefined} />
          <figcaption>
            <b>{shown.colour ?? shown.name}</b>
            {shown.colour && shown.kind !== "colour" && <span>{shown.name}</span>}
            {bad.includes(shown.id) && (
              <em>
                <Flag weight="fill" /> To fix
              </em>
            )}
          </figcaption>
        </figure>
      )}
    </div>
  );
}
