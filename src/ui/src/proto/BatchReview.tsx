/* eslint-disable @typescript-eslint/no-unused-expressions -- throwaway prototype, never merged */
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { BatchDetail } from "../api/batches";
import { galleryPicture, mediaKind, isMockup } from "../media";
import { queryClient, useData } from "../shell/query";
import { editorUrl, isOpen, rowThumbnail } from "../pages/batches/rowKinds";
import { detailQuery } from "./hero";
import { pretty } from "./names";
import { toast } from "./toast";

/** One draft at a time: the gallery, the words and the price a buyer would see, then a verdict. */
export function BatchReview({
  batch,
  onReview,
  onClose,
}: {
  batch: BatchDetail;
  onReview: (row: string, next: boolean) => void;
  onClose: () => void;
}) {
  const rows = batch.rows.filter((r) => isOpen(r) && r.reviewable);
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      rows.findIndex((r) => !r.reviewed),
    ),
  );
  const [picked, setShot] = useState<number | null>(null);
  const row = rows[at];
  const detail = useData({ ...detailQuery(row?.name ?? ""), enabled: row !== undefined }).data;
  const done = rows.filter((r) => r.reviewed).length;
  const go = useCallback(
    (to: number) => {
      setAt(Math.min(Math.max(to, 0), rows.length - 1));
      setShot(null);
    },
    [rows.length],
  );
  useEffect(() => {
    for (const near of [rows[at + 1], rows[at + 2]])
      if (near) void queryClient.prefetchQuery(detailQuery(near.name));
  }, [at, rows]);
  const good = useCallback(() => {
    if (!row) return;
    onReview(row.id, true);
    toast(<>Reviewed “{pretty(row.name)}”</>, () => (onReview(row.id, false), go(at)));
    go(at + 1);
  }, [row, onReview, go, at]);
  const pictures = (detail?.media ?? []).filter((m) => isMockup(m) || mediaKind(m) === "image");
  // Opens on the first mockup, whatever leads the gallery.
  const shot = picked ?? Math.max(0, pictures.findIndex(isMockup));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter") (e.preventDefault(), good());
      if (e.key === "ArrowRight") go(at + 1);
      if (e.key === "ArrowLeft") go(at - 1);
      if (e.key === "ArrowDown")
        (e.preventDefault(), setShot(Math.min(shot + 1, pictures.length - 1)));
      if (e.key === "ArrowUp") (e.preventDefault(), setShot(Math.max(shot - 1, 0)));
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!row) return null;
  const first = pictures[shot];
  return createPortal(
    <div className="px-review" role="dialog" aria-modal="true" aria-label={`Review ${batch.label}`}>
      <header>
        <b>{batch.label}</b>
        <span className="px-review__dots">
          {rows.map((r, i) => (
            <button
              key={r.id}
              type="button"
              aria-label={`Go to ${pretty(r.name)}`}
              className={`${r.reviewed ? "is-done" : ""} ${i === at ? "is-at" : ""}`}
              onClick={() => go(i)}
            />
          ))}
        </span>
        <span>
          {done} of {rows.length} reviewed
        </span>
        <button type="button" className="px-icon" aria-label="Close" onClick={onClose}>
          <XIcon weight="bold" />
        </button>
      </header>
      <div className="px-review__body" key={row.id}>
        <div className="px-review__stage">
          {detail && first && (
            <img key={shot} src={galleryPicture(detail, first, { size: "editor" })} alt="" />
          )}
        </div>
        <div className="px-review__reel">
          {detail &&
            pictures.map((m, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Image ${i + 1}`}
                aria-current={i === shot}
                onClick={() => setShot(i)}
              >
                <img src={galleryPicture(detail, m, { size: "tile" })} alt="" />
              </button>
            ))}
        </div>
        <div className="px-review__facts">
          <span className="px-review__name">
            <img src={rowThumbnail(batch.id, row)} alt="" />
            <b>{pretty(row.name)}</b>
          </span>
          {detail && (
            <>
              <h2>{detail.etsy.title || <em>No title yet</em>}</h2>
              <p className="px-review__price">
                {detail.resolved_prices[0]?.amount}{" "}
                <small>to {detail.resolved_prices.at(-1)?.amount}</small>
                <span>
                  {detail.colors.length} {detail.colors.length === 1 ? "colour" : "colours"}
                </span>
                <span>{detail.media.length} images</span>
              </p>
              {detail.issues.length > 0 && (
                <ul className="px-review__issues">
                  {detail.issues.slice(0, 3).map((issue, i) => (
                    <li key={i}>{issue.message}</li>
                  ))}
                </ul>
              )}
              <p>{detail.etsy.description?.lead}</p>
              <div className="px-review__tags">
                {(detail.etsy.tags ?? []).map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <footer>
        <button
          type="button"
          className="btn btn-secondary px-review__skip"
          onClick={() => go(at + 1)}
        >
          Skip <kbd>→</kbd>
        </button>
        <a
          className="btn btn-secondary"
          href={editorUrl(batch.id, row)}
          target="_blank"
          rel="noreferrer"
        >
          <ArrowSquareOutIcon /> Fix it
        </a>
        <button type="button" className="btn btn-primary" onClick={good}>
          <CheckIcon weight="bold" /> Looks good <kbd>↵</kbd>
        </button>
      </footer>
    </div>,
    document.body,
  );
}
