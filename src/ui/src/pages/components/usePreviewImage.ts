import { useState } from "react";
import { getLayerContext, type LayerContext } from "../../api/layers";
import { getListing } from "../../api/listings";
import { listingsQuery } from "../../api/queries";
import { mediaLabel } from "../../media";
import { useData } from "../../shell/query";
import { store, stored } from "../../stored";

const REMEMBERED = "component-editor-preview";
const NOTHING: LayerContext = { context: {} };

export interface PreviewImage {
  listings: string[];
  listing: string;
  images: { id: string; label: string }[];
  entry: string;
  /** What the listing's data fills in; empty until it loads. */
  data: LayerContext;
  error: string;
  look: (listing: string) => void;
  choose: (entry: string) => void;
}

/** The image a component previews on next time: the last one opened in the image editor or
 * chosen here. */
export const rememberPreviewImage = (listing: string, entry = "") =>
  store(REMEMBERED, `${listing}/${entry}`);

/** Which listing image's data a component is shown with: the one it was opened `from`
 * (`listing/entry`), else the last one used, else the first there is. It is never saved with
 * the component. */
export function usePreviewImage(from = ""): PreviewImage {
  const [picked, setPicked] = useState(() => from || stored(REMEMBERED));
  const listings = useData(listingsQuery);
  const names = listings.data?.map((row) => row.name) ?? [];
  const [wanted = "", wantedEntry] = picked.split("/");
  const listing = names.includes(wanted) ? wanted : (names[0] ?? "");
  const detail = useData({
    queryKey: ["component-preview-listing", listing],
    queryFn: () => getListing(listing),
    enabled: listing !== "",
  });
  const images = (detail.data?.media ?? []).flatMap((image) =>
    typeof image !== "string" && image.id ? [{ id: image.id, label: mediaLabel(image) }] : [],
  );
  const entry = (images.find((image) => image.id === wantedEntry) ?? images[0])?.id ?? "";
  const data = useData({
    queryKey: ["component-preview-context", listing, entry],
    queryFn: () => getLayerContext(listing, entry),
    enabled: entry !== "",
    placeholderData: (previous: LayerContext | undefined) => previous,
  });
  return {
    listings: names,
    listing,
    images,
    entry,
    data: data.data ?? NOTHING,
    error: (listings.error ?? detail.error ?? data.error)?.message ?? "",
    look: (name) => {
      setPicked(name);
      rememberPreviewImage(name);
    },
    choose: (id) => {
      setPicked(`${listing}/${id}`);
      rememberPreviewImage(listing, id);
    },
  };
}
