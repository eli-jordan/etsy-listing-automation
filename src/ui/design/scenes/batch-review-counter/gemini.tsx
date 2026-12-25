import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/csr/CaretUp";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { SpeakerHighIcon } from "@phosphor-icons/react/dist/csr/SpeakerHigh";
import { SpeakerSlashIcon } from "@phosphor-icons/react/dist/csr/SpeakerSlash";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useMemo, useState } from "react";
import {
  BATCH,
  BATCH_SETUP,
  CHOICES,
  LISTINGS,
  REVIEWED,
  at,
  type Listing,
  type Media,
} from "../batch-review-v2/_fixtures";
import "../../../src/tailwind.css";
import "./_gemini.css";

export const meta = {
  title: "Gemini: Fixed proof sheet, exception-first rail, print loupe",
  viewport: "laptop",
  description:
    "Every image keeps a generous fixed home on a calm two-band proof sheet while batch progress moves to a segmented top bar and routine setup collapses until something differs.",
};

const REASONS = ["Too low", "Too big", "Hard to read"] as const;

type PriceChoice = "batch" | "keep";

type FlagMap = Record<string, string>;

const mediaKey = (listingId: string, mediaId: string) => `${listingId}/${mediaId}`;

function splitMedia(media: Media[]) {
  const hero = media[0];
  const cards = media.filter((m) => m.kind === "card");
  const scenes = media.filter((m) => m.kind === "video" || m.kind === "photo");
  const colours = media.filter((m, i) => i > 0 && m.kind === "colour");
  return { hero, scenes, colours, cards };
}

function describeMedia(m: Media) {
  if (m.kind === "video") return `Video · ${m.colour ?? m.name}`;
  return m.colour ? `${m.name} · ${m.colour}` : m.name;
}

function listingStatus(
  listing: Listing,
  approved: Set<string>,
  flags: FlagMap,
  priceChoices: Record<string, PriceChoice>,
) {
  const flaggedCount = listing.media.filter((m) => mediaKey(listing.id, m.id) in flags).length;
  const priceDiffers =
    listing.setup.pricing !== BATCH_SETUP.pricing && !(listing.id in priceChoices);
  if (approved.has(listing.id)) return "approved" as const;
  if (flaggedCount > 0) return "flagged" as const;
  if (priceDiffers) return "differs" as const;
  return "waiting" as const;
}

type TopBarProps = {
  index: number;
  summaryOpen: boolean;
  approved: Set<string>;
  flags: FlagMap;
  priceChoices: Record<string, PriceChoice>;
  differsList: Listing[];
  flaggedList: Listing[];
  onSelect: (idx: number) => void;
  onToggleSummary: () => void;
};

function TopBar({
  index,
  summaryOpen,
  approved,
  flags,
  priceChoices,
  differsList,
  flaggedList,
  onSelect,
  onToggleSummary,
}: TopBarProps) {
  const [hovered, setHovered] = useState<number | null>(null);

  return (
    <header className="gemini-topbar">
      <div className="gemini-topbar__left">
        <button
          type="button"
          className="gemini-back"
          onClick={onToggleSummary}
          aria-label={summaryOpen ? "Return to listing review" : "View batch summary"}
        >
          <ArrowLeftIcon size={17} weight="bold" />
          <span className="gemini-back__title">{BATCH.label}</span>
        </button>
      </div>

      <nav className="gemini-rail" aria-label="Listings in this batch">
        <div className="gemini-rail__track">
          {LISTINGS.map((item, i) => {
            const st = listingStatus(item, approved, flags, priceChoices);
            const current = !summaryOpen && i === index;
            const statusText =
              st === "approved"
                ? "Approved"
                : st === "flagged"
                  ? "Flagged to fix"
                  : st === "differs"
                    ? "Price differs"
                    : "Not reviewed";
            return (
              <div
                key={item.id}
                className="gemini-seg-wrap"
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered((h) => (h === i ? null : h))}
              >
                <button
                  type="button"
                  data-listing-seg={item.id}
                  className={[
                    "gemini-seg",
                    st !== "waiting" ? `gemini-seg--${st}` : "",
                    current ? "gemini-seg--current" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  aria-label={`${i + 1}. ${item.name}, ${statusText}`}
                  aria-current={current ? "step" : undefined}
                  onClick={() => {
                    setHovered(null);
                    onSelect(i);
                  }}
                />
                {hovered === i && (
                  <div className="gemini-seg-tip" role="tooltip">
                    <img src={item.media[0].src} alt="" />
                    <div>
                      <div className="gemini-seg-tip__name">{item.name}</div>
                      <div className="gemini-seg-tip__meta">{statusText}</div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <span className="gemini-rail__count">
          {summaryOpen ? `${LISTINGS.length} listings` : `${index + 1} of ${LISTINGS.length}`}
        </span>
      </nav>

      <div className="gemini-topbar__right">
        {differsList.length > 0 && (
          <button
            type="button"
            className="gemini-pill gemini-pill--warn"
            data-jump-price
            onClick={() => onSelect(at(differsList[0].id))}
          >
            <WarningIcon size={14} weight="fill" />
            {differsList.length} price differs
          </button>
        )}
        {flaggedList.length > 0 && (
          <button
            type="button"
            className="gemini-pill gemini-pill--danger"
            data-jump-flagged
            onClick={() => onSelect(at(flaggedList[0].id))}
          >
            <FlagIcon size={13} weight="fill" />
            {flaggedList.length} to fix
          </button>
        )}
        <button
          type="button"
          className="gemini-pill gemini-pill--summary"
          data-open-summary
          onClick={onToggleSummary}
        >
          {summaryOpen ? "Back to review" : `${approved.size} of ${LISTINGS.length} approved`}
        </button>
      </div>
    </header>
  );
}

type TileProps = {
  media: Media;
  listingId: string;
  isHero?: boolean;
  showScenePill?: boolean;
  flagged: boolean;
  onOpen: (media: Media) => void;
  onToggleFlag: (media: Media) => void;
};

function PhotoTile({
  media,
  listingId,
  isHero,
  showScenePill,
  flagged,
  onOpen,
  onToggleFlag,
}: TileProps) {
  return (
    <div
      className={[
        "gemini-tile",
        isHero ? "gemini-tile--hero" : "",
        flagged ? "gemini-tile--flagged" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-tile-id={`${listingId}--${media.id}`}
    >
      <button
        type="button"
        className="gemini-tile__open"
        aria-label={`Inspect ${describeMedia(media)}`}
        onClick={() => onOpen(media)}
      >
        <img src={media.src} alt={describeMedia(media)} />
      </button>

      {isHero && (
        <span className="gemini-badge gemini-badge--hero">
          First image <span>· {media.colour}</span>
        </span>
      )}

      {media.kind === "video" && (
        <>
          <span className="gemini-badge gemini-badge--video">
            <PlayIcon size={11} weight="fill" />
            Video
            <span className="gemini-badge--video-time">0:12</span>
          </span>
          <span className="gemini-video-play" aria-hidden="true">
            <PlayIcon size={13} weight="fill" />
          </span>
        </>
      )}

      {showScenePill && !isHero && media.kind === "photo" && (
        <span className="gemini-badge gemini-badge--scene">
          {media.colour ?? media.name}
        </span>
      )}

      <button
        type="button"
        className={`gemini-tile__flag ${flagged ? "gemini-tile__flag--on" : ""}`}
        aria-label={flagged ? `Unflag ${describeMedia(media)}` : `Flag ${describeMedia(media)}`}
        aria-pressed={flagged}
        data-flag-tile={media.id}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFlag(media);
        }}
      >
        <FlagIcon size={12} weight={flagged ? "fill" : "bold"} />
        {flagged && <span>Flagged</span>}
      </button>
    </div>
  );
}

type LightboxProps = {
  listing: Listing;
  media: Media;
  flags: FlagMap;
  onSelectMedia: (m: Media) => void;
  onToggleFlag: (m: Media) => void;
  onSetReason: (m: Media, reason: string) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
};

function Lightbox({
  listing,
  media,
  flags,
  onSelectMedia,
  onToggleFlag,
  onSetReason,
  onClose,
  onNotify,
}: LightboxProps) {
  const [zoomed, setZoomed] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(32);

  const items = listing.media;
  const idx = items.findIndex((m) => m.id === media.id);
  const key = mediaKey(listing.id, media.id);
  const isFlagged = key in flags;
  const reason = flags[key] ?? "";

  useEffect(() => {
    setZoomed(false);
    setPlaying(true);
    setProgress(32);
  }, [media.id]);

  useEffect(() => {
    if (media.kind !== "video" || !playing) return;
    const t = window.setInterval(() => {
      setProgress((p) => (p >= 100 ? 0 : p + 4));
    }, 320);
    return () => window.clearInterval(t);
  }, [media.kind, playing]);

  const step = (dir: -1 | 1) => {
    const next = (idx + dir + items.length) % items.length;
    onSelectMedia(items[next]);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        step(1);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        onToggleFlag(media);
      } else if ((e.key === "z" || e.key === "Z") && media.kind !== "video") {
        e.preventDefault();
        setZoomed((z) => !z);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const seconds = Math.round((progress / 100) * 12);

  return (
    <div
      className="gemini-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect ${describeMedia(media)}`}
      onClick={onClose}
    >
      <div className="gemini-lightbox__top" onClick={(e) => e.stopPropagation()}>
        <div className="gemini-lightbox__meta">
          <span className="gemini-lightbox__title">{describeMedia(media)}</span>
          <span className="gemini-lightbox__pos">
            {idx + 1} of {items.length}
          </span>
        </div>

        <div className="gemini-lightbox__actions">
          {media.kind !== "video" && (
            <button
              type="button"
              className={`gemini-lb-btn ${zoomed ? "gemini-lb-btn--active" : ""}`}
              data-lb-zoom
              onClick={() => setZoomed((z) => !z)}
            >
              {zoomed ? <MagnifyingGlassMinusIcon size={15} /> : <MagnifyingGlassPlusIcon size={15} />}
              {zoomed ? "Fit" : "Zoom print"}
              <span className="gemini-lb-key">Z</span>
            </button>
          )}
          <button
            type="button"
            className={`gemini-lb-btn ${isFlagged ? "gemini-lb-btn--flagged" : ""}`}
            data-lb-flag
            onClick={() => onToggleFlag(media)}
          >
            <FlagIcon size={14} weight={isFlagged ? "fill" : "bold"} />
            {isFlagged ? "Flagged" : "Flag"}
            <span className="gemini-lb-key">F</span>
          </button>
          {media.kind !== "card" && (
            <button
              type="button"
              className="gemini-lb-btn"
              onClick={() => onNotify(`Opened ${describeMedia(media)} in image editor`)}
            >
              <PencilSimpleIcon size={14} />
              Edit image
            </button>
          )}
          <button
            type="button"
            className="gemini-lb-btn gemini-lb-btn--close"
            data-lb-close
            onClick={onClose}
          >
            <XIcon size={15} weight="bold" />
            Close
          </button>
        </div>
      </div>

      <div className="gemini-lightbox__stage" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="gemini-lb-arrow"
          aria-label="Previous image"
          onClick={() => step(-1)}
        >
          <ArrowLeftIcon size={20} weight="bold" />
        </button>

        <div
          className={[
            "gemini-lb-frame",
            zoomed ? "gemini-lb-frame--zoomed" : "",
            isFlagged ? "gemini-lb-frame--flagged" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={() => {
            if (media.kind !== "video") setZoomed((z) => !z);
          }}
        >
          <img src={media.src} alt={describeMedia(media)} />
          {media.kind === "video" && (
            <div className="gemini-video-bar" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="gemini-video-bar__btn"
                aria-label={playing ? "Pause video" : "Play video"}
                onClick={() => setPlaying((p) => !p)}
              >
                {playing ? <PauseIcon size={15} weight="fill" /> : <PlayIcon size={15} weight="fill" />}
              </button>
              <div className="gemini-video-bar__track">
                <div className="gemini-video-bar__fill" style={{ width: `${progress}%` }} />
              </div>
              <span className="gemini-video-bar__time">
                0:{seconds.toString().padStart(2, "0")} / 0:12
              </span>
              <button
                type="button"
                className="gemini-video-bar__btn"
                aria-label={muted ? "Unmute video" : "Mute video"}
                onClick={() => setMuted((m) => !m)}
              >
                {muted ? <SpeakerSlashIcon size={15} /> : <SpeakerHighIcon size={15} />}
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="gemini-lb-arrow"
          aria-label="Next image"
          onClick={() => step(1)}
        >
          <ArrowRightIcon size={20} weight="bold" />
        </button>
      </div>

      {isFlagged && (
        <div className="gemini-lb-reasons" onClick={(e) => e.stopPropagation()}>
          <span className="gemini-lb-reasons__label">Note (optional):</span>
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              className={`gemini-lb-reason ${reason === r ? "gemini-lb-reason--on" : ""}`}
              onClick={() => onSetReason(media, reason === r ? "" : r)}
            >
              {r}
            </button>
          ))}
        </div>
      )}

      <div className="gemini-lightbox__strip" onClick={(e) => e.stopPropagation()}>
        {items.map((item) => {
          const on = item.id === media.id;
          const itemFlagged = mediaKey(listing.id, item.id) in flags;
          return (
            <button
              key={item.id}
              type="button"
              className={[
                "gemini-lb-thumb",
                on ? "gemini-lb-thumb--on" : "",
                itemFlagged ? "gemini-lb-thumb--flagged" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label={describeMedia(item)}
              onClick={() => onSelectMedia(item)}
            >
              <img src={item.src} alt="" />
              {itemFlagged && <span className="gemini-lb-thumb__dot" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type SummaryProps = {
  approved: Set<string>;
  flags: FlagMap;
  priceChoices: Record<string, PriceChoice>;
  onOpenListing: (idx: number) => void;
  onNotify: (msg: string) => void;
};

function BatchSummary({
  approved,
  flags,
  priceChoices,
  onOpenListing,
  onNotify,
}: SummaryProps) {
  const flaggedListings = LISTINGS.filter((l) =>
    l.media.some((m) => mediaKey(l.id, m.id) in flags),
  );
  const priceListings = LISTINGS.filter(
    (l) => l.setup.pricing !== BATCH_SETUP.pricing && !(l.id in priceChoices),
  );
  const readyListings = LISTINGS.filter((l) => approved.has(l.id));
  const waitingListings = LISTINGS.filter(
    (l) =>
      !approved.has(l.id) &&
      !flaggedListings.some((f) => f.id === l.id) &&
      !priceListings.some((p) => p.id === l.id),
  );

  const attentionCount = flaggedListings.length + priceListings.length;
  const heading =
    flaggedListings.length > 0 && priceListings.length > 0
      ? `${readyListings.length} approved, ${attentionCount} need attention`
      : flaggedListings.length > 0
        ? `${readyListings.length} approved, ${flaggedListings.length} to fix`
        : priceListings.length > 0
          ? `${readyListings.length} approved, ${priceListings.length} price to check`
          : readyListings.length === LISTINGS.length
            ? `All ${LISTINGS.length} listings approved`
            : `${readyListings.length} of ${LISTINGS.length} approved`;

  return (
    <main className="gemini-summary">
      <div className="gemini-summary__wrap">
        <div className="gemini-summary__head">
          <div>
            <h1 className="gemini-summary__title">{heading}</h1>
            <div className="gemini-summary__sub">
              {CHOICES[BATCH_SETUP.garment].name} · {CHOICES[BATCH_SETUP.pricing].about} ·{" "}
              {CHOICES[BATCH_SETUP.description].name}
            </div>
          </div>

          <button
            type="button"
            className="gemini-deploy-btn"
            disabled={readyListings.length === 0}
            onClick={() =>
              onNotify(`Queued ${readyListings.length} drafts for Etsy`)
            }
          >
            Deploy {readyListings.length} {readyListings.length === 1 ? "draft" : "drafts"} to Etsy
            <ArrowRightIcon size={17} weight="bold" />
          </button>
        </div>

        {(flaggedListings.length > 0 || priceListings.length > 0) && (
          <section className="gemini-summary__section">
            <div className="gemini-summary__label">Needs attention</div>
            <div className="gemini-fix-list">
              {flaggedListings.map((l) => {
                const flaggedMedia = l.media.filter((m) => mediaKey(l.id, m.id) in flags);
                const first = flaggedMedia[0];
                const note = flags[mediaKey(l.id, first.id)];
                return (
                  <div key={l.id} className="gemini-fix-card">
                    <div className="gemini-fix-card__left">
                      <img
                        src={first.src}
                        alt={describeMedia(first)}
                        className="gemini-fix-card__thumb"
                      />
                      <div>
                        <div className="gemini-fix-card__name">{l.name}</div>
                        <div className="gemini-fix-card__detail">
                          {describeMedia(first)}
                          {note ? ` · ${note}` : ""}
                          {flaggedMedia.length > 1 ? ` (+${flaggedMedia.length - 1} more)` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="gemini-fix-card__actions">
                      <button
                        type="button"
                        className="gemini-mini-btn gemini-mini-btn--ghost"
                        onClick={() => onNotify(`Opened ${describeMedia(first)} in image editor`)}
                      >
                        <PencilSimpleIcon size={13} />
                        Edit image
                      </button>
                      <button
                        type="button"
                        className="gemini-mini-btn gemini-mini-btn--primary"
                        onClick={() => onOpenListing(at(l.id))}
                      >
                        Review again
                      </button>
                    </div>
                  </div>
                );
              })}

              {priceListings.map((l) => (
                <div key={l.id} className="gemini-fix-card gemini-fix-card--warn">
                  <div className="gemini-fix-card__left">
                    <img
                      src={l.media[0].src}
                      alt={l.name}
                      className="gemini-fix-card__thumb"
                    />
                    <div>
                      <div className="gemini-fix-card__name">{l.name}</div>
                      <div className="gemini-fix-card__detail">
                        Uses {CHOICES[l.setup.pricing].name} ({CHOICES[l.setup.pricing].about}) instead of{" "}
                        {CHOICES[BATCH_SETUP.pricing].name}
                      </div>
                    </div>
                  </div>
                  <div className="gemini-fix-card__actions">
                    <button
                      type="button"
                      className="gemini-mini-btn gemini-mini-btn--primary"
                      onClick={() => onOpenListing(at(l.id))}
                    >
                      Check price
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="gemini-summary__section">
          <div className="gemini-summary__label">
            Approved ({readyListings.length})
            {waitingListings.length > 0 ? ` · ${waitingListings.length} remaining` : ""}
          </div>
          <div className="gemini-summary-grid">
            {[...readyListings, ...waitingListings].map((l) => {
              const isOk = approved.has(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  className={`gemini-sum-card ${isOk ? "" : "gemini-sum-card--waiting"}`}
                  onClick={() => onOpenListing(at(l.id))}
                >
                  <div className="gemini-sum-card__img">
                    <img src={l.media[0].src} alt={l.name} />
                    {isOk && (
                      <span className="gemini-sum-card__dot gemini-sum-card__dot--approved">
                        <CheckIcon size={13} weight="bold" />
                      </span>
                    )}
                  </div>
                  <span className="gemini-sum-card__name">{l.name}</span>
                  {!isOk && <span className="gemini-sum-card__sub">Not reviewed</span>}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}

export default function GeminiCounterProposal() {
  const [index, setIndex] = useState(() => at("after-rain"));
  const [approved, setApproved] = useState<Set<string>>(() => new Set(REVIEWED));
  const [flags, setFlags] = useState<FlagMap>({});
  const [priceChoices, setPriceChoices] = useState<Record<string, PriceChoice>>({});
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [leads, setLeads] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<"title" | "lead" | null>(null);
  const [draft, setDraft] = useState("");
  const [tagsOpen, setTagsOpen] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState<Media | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const listing = LISTINGS[index];
  const { hero, scenes, colours, cards } = useMemo(
    () => splitMedia(listing.media),
    [listing],
  );

  const currentTitle = titles[listing.id] ?? listing.title;
  const currentLead = leads[listing.id] ?? listing.lead;

  const listingFlaggedMedia = useMemo(
    () => listing.media.filter((m) => mediaKey(listing.id, m.id) in flags),
    [listing, flags],
  );
  const hasFlags = listingFlaggedMedia.length > 0;
  const isApproved = approved.has(listing.id);
  const rawPriceDiffers = listing.setup.pricing !== BATCH_SETUP.pricing;
  const priceDecision = priceChoices[listing.id];
  const unresolvedPrice = rawPriceDiffers && !priceDecision;

  const differsList = useMemo(
    () =>
      LISTINGS.filter(
        (l) => l.setup.pricing !== BATCH_SETUP.pricing && !(l.id in priceChoices),
      ),
    [priceChoices],
  );
  const flaggedList = useMemo(
    () => LISTINGS.filter((l) => l.media.some((m) => mediaKey(l.id, m.id) in flags)),
    [flags],
  );

  const notify = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const goTo = (nextIdx: number) => {
    setSummaryOpen(false);
    setIndex(nextIdx);
    setEditing(null);
    setTagsOpen(false);
    setLightboxMedia(null);
  };

  const toggleFlag = (m: Media) => {
    const k = mediaKey(listing.id, m.id);
    setFlags((prev) => {
      const next = { ...prev };
      if (k in next) {
        delete next[k];
      } else {
        next[k] = "";
      }
      return next;
    });
    setApproved((prev) => {
      if (!prev.has(listing.id)) return prev;
      const next = new Set(prev);
      next.delete(listing.id);
      return next;
    });
  };

  const setReason = (m: Media, reason: string) => {
    const k = mediaKey(listing.id, m.id);
    setFlags((prev) => ({ ...prev, [k]: reason }));
  };

  const findNextToReview = (nextApproved: Set<string>, nextFlags: FlagMap) => {
    for (let offset = 1; offset <= LISTINGS.length; offset++) {
      const candidateIdx = (index + offset) % LISTINGS.length;
      const candidate = LISTINGS[candidateIdx];
      const hasFlag = candidate.media.some((m) => mediaKey(candidate.id, m.id) in nextFlags);
      if (!nextApproved.has(candidate.id) && !hasFlag) {
        return candidateIdx;
      }
    }
    return null;
  };

  const handlePrimaryAction = () => {
    if (unresolvedPrice) return;
    if (hasFlags) {
      const nextIdx = findNextToReview(approved, flags);
      if (nextIdx === null) {
        setSummaryOpen(true);
      } else {
        goTo(nextIdx);
      }
      return;
    }

    const nextApproved = new Set(approved);
    nextApproved.add(listing.id);
    setApproved(nextApproved);

    const nextIdx = findNextToReview(nextApproved, flags);
    if (nextIdx === null) {
      setSummaryOpen(true);
    } else {
      goTo(nextIdx);
    }
  };

  useEffect(() => {
    if (lightboxMedia || editing || summaryOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (target?.tagName === "BUTTON") return;
        e.preventDefault();
        handlePrimaryAction();
      } else if (e.key === "ArrowUp" || e.key === "[") {
        e.preventDefault();
        if (index > 0) goTo(index - 1);
      } else if (e.key === "ArrowDown" || e.key === "]") {
        e.preventDefault();
        if (index < LISTINGS.length - 1) goTo(index + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const effectivePricingId =
    priceDecision === "batch" ? BATCH_SETUP.pricing : listing.setup.pricing;
  const effectivePrice = CHOICES[effectivePricingId];

  const startEdit = (which: "title" | "lead") => {
    setEditing(which);
    setDraft(which === "title" ? currentTitle : currentLead);
  };

  const saveEdit = () => {
    const trimmed = draft.trim();
    if (trimmed) {
      if (editing === "title") {
        setTitles((prev) => ({ ...prev, [listing.id]: trimmed }));
      } else if (editing === "lead") {
        setLeads((prev) => ({ ...prev, [listing.id]: trimmed }));
      }
    }
    setEditing(null);
  };

  const manyColours = colours.length > 4;

  return (
    <div className="gemini-shell">
      <TopBar
        index={index}
        summaryOpen={summaryOpen}
        approved={approved}
        flags={flags}
        priceChoices={priceChoices}
        differsList={differsList}
        flaggedList={flaggedList}
        onSelect={goTo}
        onToggleSummary={() => setSummaryOpen((s) => !s)}
      />

      {summaryOpen ? (
        <BatchSummary
          approved={approved}
          flags={flags}
          priceChoices={priceChoices}
          onOpenListing={goTo}
          onNotify={notify}
        />
      ) : (
        <div className="gemini-main">
          {/* Left: Two-band fixed-home proof sheet */}
          <section
            className={`gemini-sheet ${manyColours ? "gemini-sheet--many" : "gemini-sheet--few"}`}
            aria-label="Listing images"
          >
            <div className="gemini-sheet__inner">
              <div className="gemini-band">
                <div className="gemini-band__head">
                  <span className="gemini-band__title">
                    Listing photos
                    <span className="gemini-band__count">{1 + scenes.length}</span>
                  </span>
                  <div className="gemini-shared">
                    <span className="gemini-shared__label">On every listing</span>
                    {cards.map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        className="gemini-shared__chip"
                        onClick={() => setLightboxMedia(card)}
                      >
                        <img src={card.src} alt="" />
                        {card.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gemini-band1-grid">
                  <PhotoTile
                    media={hero}
                    listingId={listing.id}
                    isHero
                    flagged={mediaKey(listing.id, hero.id) in flags}
                    onOpen={setLightboxMedia}
                    onToggleFlag={toggleFlag}
                  />
                  {scenes.map((m) => (
                    <PhotoTile
                      key={m.id}
                      media={m}
                      listingId={listing.id}
                      showScenePill
                      flagged={mediaKey(listing.id, m.id) in flags}
                      onOpen={setLightboxMedia}
                      onToggleFlag={toggleFlag}
                    />
                  ))}
                </div>
              </div>

              <div className="gemini-band">
                <div className="gemini-band__head">
                  <span className="gemini-band__title">
                    Other colours
                    <span className="gemini-band__count">{colours.length}</span>
                  </span>
                </div>

                <div
                  className={
                    manyColours ? "gemini-band2-grid--many" : "gemini-band2-grid--few"
                  }
                >
                  {colours.map((m) => {
                    const isFlagged = mediaKey(listing.id, m.id) in flags;
                    return (
                      <div
                        key={m.id}
                        className={`gemini-colour-item ${
                          isFlagged ? "gemini-colour-item--flagged" : ""
                        }`}
                      >
                        <PhotoTile
                          media={m}
                          listingId={listing.id}
                          flagged={isFlagged}
                          onOpen={setLightboxMedia}
                          onToggleFlag={toggleFlag}
                        />
                        <span className="gemini-colour-item__name">{m.colour}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Right: Exception-first inspector & decision dock */}
          <aside className="gemini-panel" aria-label="Listing details">
            <div className="gemini-panel__scroll">
              <div className="gemini-panel__head">
                <h2 className="gemini-panel__name">{listing.name}</h2>
                {isApproved ? (
                  <span className="gemini-status gemini-status--approved">
                    <CheckIcon size={12} weight="bold" />
                    Approved
                  </span>
                ) : hasFlags ? (
                  <span className="gemini-status gemini-status--flagged">
                    <FlagIcon size={12} weight="fill" />
                    {listingFlaggedMedia.length} to fix
                  </span>
                ) : unresolvedPrice ? (
                  <span className="gemini-status gemini-status--differs">
                    <WarningIcon size={12} weight="fill" />
                    Price differs
                  </span>
                ) : null}
              </div>

              {/* Priority 2: Title */}
              <div className="gemini-field">
                <div className="gemini-field__head">
                  <span className="gemini-field__label">
                    Title
                    <PencilSimpleIcon size={12} />
                  </span>
                  <span
                    className={`gemini-field__meta ${
                      (editing === "title" ? draft.length : currentTitle.length) > 140
                        ? "gemini-field__meta--over"
                        : ""
                    }`}
                  >
                    {editing === "title" ? draft.length : currentTitle.length}/140
                  </span>
                </div>

                {editing === "title" ? (
                  <div className="gemini-inline-edit">
                    <textarea
                      rows={3}
                      value={draft}
                      autoFocus
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                    <div className="gemini-inline-edit__actions">
                      <button
                        type="button"
                        className="gemini-mini-btn gemini-mini-btn--primary"
                        onClick={saveEdit}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="gemini-mini-btn gemini-mini-btn--ghost"
                        onClick={() => setEditing(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="gemini-edit-trigger"
                    onClick={() => startEdit("title")}
                    aria-label="Edit title"
                  >
                    <div className="gemini-title-text">{currentTitle}</div>
                  </button>
                )}
              </div>

              {/* Priority 3: Description lead */}
              <div className="gemini-field">
                <div className="gemini-field__head">
                  <span className="gemini-field__label">
                    Description lead
                    <PencilSimpleIcon size={12} />
                  </span>
                </div>

                {editing === "lead" ? (
                  <div className="gemini-inline-edit">
                    <textarea
                      rows={4}
                      value={draft}
                      autoFocus
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                    <div className="gemini-inline-edit__actions">
                      <button
                        type="button"
                        className="gemini-mini-btn gemini-mini-btn--primary"
                        onClick={saveEdit}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="gemini-mini-btn gemini-mini-btn--ghost"
                        onClick={() => setEditing(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="gemini-edit-trigger"
                    onClick={() => startEdit("lead")}
                    aria-label="Edit description lead"
                  >
                    <div className="gemini-lead-text">{currentLead}</div>
                  </button>
                )}
              </div>

              {/* Setup verification: quiet when matching, unmistakable when differing */}
              {unresolvedPrice ? (
                <div className="gemini-setup gemini-setup--warn" data-price-card>
                  <div className="gemini-setup__head">
                    <span className="gemini-setup__head-left">
                      <WarningIcon size={15} weight="fill" />
                      Price differs from batch
                    </span>
                  </div>
                  <div className="gemini-price-choices">
                    <button
                      type="button"
                      className="gemini-price-opt"
                      data-price-use-batch
                      onClick={() =>
                        setPriceChoices((prev) => ({ ...prev, [listing.id]: "batch" }))
                      }
                    >
                      <span className="gemini-price-opt__main">
                        Use {CHOICES[BATCH_SETUP.pricing].about}
                      </span>
                      <span className="gemini-price-opt__sub">
                        {CHOICES[BATCH_SETUP.pricing].name}, same as the other{" "}
                        {LISTINGS.length - 1}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="gemini-price-opt"
                      data-price-keep
                      onClick={() =>
                        setPriceChoices((prev) => ({ ...prev, [listing.id]: "keep" }))
                      }
                    >
                      <span className="gemini-price-opt__main">
                        Keep {CHOICES[listing.setup.pricing].about}
                      </span>
                      <span className="gemini-price-opt__sub">
                        {CHOICES[listing.setup.pricing].name}, only on this listing
                      </span>
                    </button>
                  </div>
                  <div className="gemini-setup__other">
                    {CHOICES[listing.setup.garment].name} ·{" "}
                    {CHOICES[listing.setup.description].name} match batch
                  </div>
                </div>
              ) : (
                <div className="gemini-setup">
                  <div className="gemini-setup__head">
                    <span className="gemini-setup__head-left">
                      <CheckIcon size={14} weight="bold" />
                      {priceDecision === "batch"
                        ? "Price matched to batch"
                        : priceDecision === "keep"
                          ? `Keeping ${CHOICES[listing.setup.pricing].name}`
                          : "Same setup as batch"}
                    </span>
                    {priceDecision && (
                      <button
                        type="button"
                        className="gemini-setup__change"
                        onClick={() =>
                          setPriceChoices((prev) => {
                            const next = { ...prev };
                            delete next[listing.id];
                            return next;
                          })
                        }
                      >
                        Change
                      </button>
                    )}
                  </div>
                  <div className="gemini-setup__specs">
                    {CHOICES[listing.setup.garment].name} · {effectivePrice.about} (
                    {effectivePrice.name}) · {CHOICES[listing.setup.description].name}
                  </div>
                </div>
              )}

              {/* Flagged images list — only appears when something is flagged */}
              {hasFlags && (
                <div className="gemini-flagged-box" data-flagged-box>
                  <div className="gemini-flagged-box__title">
                    <FlagIcon size={14} weight="fill" />
                    {listingFlaggedMedia.length}{" "}
                    {listingFlaggedMedia.length === 1 ? "image" : "images"} flagged
                  </div>
                  {listingFlaggedMedia.map((m) => {
                    const reason = flags[mediaKey(listing.id, m.id)] ?? "";
                    return (
                      <div key={m.id} className="gemini-flagged-item">
                        <div className="gemini-flagged-item__top">
                          <img
                            src={m.src}
                            alt={describeMedia(m)}
                            className="gemini-flagged-item__thumb"
                            onClick={() => setLightboxMedia(m)}
                          />
                          <div
                            className="gemini-flagged-item__info"
                            onClick={() => setLightboxMedia(m)}
                          >
                            <div className="gemini-flagged-item__name">{m.name}</div>
                            <div className="gemini-flagged-item__sub">
                              {m.colour ?? "Shared card"}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="gemini-flagged-item__remove"
                            aria-label={`Remove flag from ${describeMedia(m)}`}
                            onClick={() => toggleFlag(m)}
                          >
                            <XIcon size={14} weight="bold" />
                          </button>
                        </div>
                        <div className="gemini-reasons">
                          {REASONS.map((r) => (
                            <button
                              key={r}
                              type="button"
                              data-reason={r}
                              className={`gemini-reason ${
                                reason === r ? "gemini-reason--on" : ""
                              }`}
                              onClick={() => setReason(m, reason === r ? "" : r)}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Optional tags */}
              <div className="gemini-tags">
                <button
                  type="button"
                  className="gemini-tags__toggle"
                  aria-expanded={tagsOpen}
                  onClick={() => setTagsOpen((o) => !o)}
                >
                  {listing.tags.length} tags
                  {tagsOpen ? <CaretUpIcon size={13} /> : <CaretDownIcon size={13} />}
                </button>
                {tagsOpen && (
                  <div className="gemini-tags__list">
                    {listing.tags.map((tag) => (
                      <span key={tag} className="gemini-tag-chip">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Pinned decision footer */}
            <div className="gemini-panel__footer">
              <button
                type="button"
                data-primary-cta
                disabled={unresolvedPrice}
                className={[
                  "gemini-cta",
                  hasFlags
                    ? "gemini-cta--flagged"
                    : isApproved
                      ? "gemini-cta--approved"
                      : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={handlePrimaryAction}
              >
                {unresolvedPrice ? (
                  "Choose a price to approve"
                ) : hasFlags ? (
                  <>
                    <FlagIcon size={16} weight="fill" />
                    Set aside, {listingFlaggedMedia.length} to fix
                    <span className="gemini-keycap">↵</span>
                  </>
                ) : isApproved ? (
                  <>
                    <CheckIcon size={17} weight="bold" />
                    Approved · Next
                    <span className="gemini-keycap">↵</span>
                  </>
                ) : (
                  <>
                    <CheckIcon size={17} weight="bold" />
                    Approve and next
                    <span className="gemini-keycap">↵</span>
                  </>
                )}
              </button>

              <div className="gemini-footer-nav">
                <div className="gemini-nav-group">
                  <button
                    type="button"
                    className="gemini-nav-btn"
                    disabled={index === 0}
                    onClick={() => goTo(index - 1)}
                  >
                    <ArrowLeftIcon size={13} weight="bold" />
                    Previous
                  </button>
                  <button
                    type="button"
                    className="gemini-nav-btn"
                    disabled={index === LISTINGS.length - 1}
                    onClick={() => goTo(index + 1)}
                  >
                    Next
                    <ArrowRightIcon size={13} weight="bold" />
                  </button>
                </div>

                <button
                  type="button"
                  className="gemini-nav-btn"
                  onClick={() => notify(`Opened ${listing.name} in full editor`)}
                >
                  Open in editor
                  <ArrowSquareOutIcon size={13} />
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {lightboxMedia && (
        <Lightbox
          listing={listing}
          media={lightboxMedia}
          flags={flags}
          onSelectMedia={setLightboxMedia}
          onToggleFlag={toggleFlag}
          onSetReason={setReason}
          onClose={() => setLightboxMedia(null)}
          onNotify={notify}
        />
      )}

      {toast && (
        <div className="gemini-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
