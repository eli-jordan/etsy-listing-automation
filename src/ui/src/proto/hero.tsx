/* eslint-disable react-refresh/only-export-components -- throwaway prototype, never merged */
import { useEffect, useRef, useState } from "react";
import { getListing, listingDesignThumbnailUrl } from "../api/listings";
import { galleryPicture, isMockup, mediaKind } from "../media";
import { useData } from "../shell/query";
import type { ListingDetail, ListingSummary } from "../types";

export const detailQuery = (name: string) => ({
  queryKey: ["proto-detail", name],
  queryFn: () => getListing(name),
  staleTime: 60_000,
});
export function heroOf(detail: ListingDetail, size: "tile" | "editor" = "tile"): string | null {
  const entry =
    detail.media.find(isMockup) ?? detail.media.find((m) => mediaKind(m) === "image") ?? null;
  return entry === null ? null : galleryPicture(detail, entry, { size });
}
/** The listing's first mockup, asked for once its tile is near the screen; its design till then. */
export function Hero({
  row,
  size = "tile",
  eager = false,
}: {
  row: ListingSummary;
  size?: "tile" | "editor";
  eager?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(eager);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (near || !box.current) return;
    const seen = new IntersectionObserver((e) => e[0]?.isIntersecting && setNear(true), {
      rootMargin: "500px",
    });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, [near]);
  const detail = useData({ ...detailQuery(row.name), enabled: near }).data;
  const src = detail ? heroOf(detail, size) : null;
  return (
    <span
      ref={box}
      className={`px-hero ${row.design_backdrop === "light" ? "px-hero--light" : ""}`}
    >
      {row.design !== null && !ready && (
        <img
          className="px-hero__design"
          src={listingDesignThumbnailUrl(row.design, row.design_version)}
          alt=""
        />
      )}
      {src && (
        <img
          className={`px-hero__photo ${ready ? "is-ready" : ""}`}
          src={src}
          alt=""
          onLoad={() => setReady(true)}
        />
      )}
    </span>
  );
}
