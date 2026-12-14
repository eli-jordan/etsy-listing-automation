import { useState } from "react";
import { getLayerContext } from "../../api/layers";
import { getListing } from "../../api/listings";
import { listingsQuery } from "../../api/queries";
import { useData } from "../../shell/query";
import { ErrorText } from "../../components/ui/ErrorText";

const PREVIEW = "component-editor-preview";
export function rememberedPreview(): string {
  try {
    return localStorage.getItem(PREVIEW) ?? "";
  } catch {
    return "";
  }
}

export function useComponentPreview(from: string) {
  const [pick, setPick] = useState(from || rememberedPreview());
  const listings = useData(listingsQuery);
  const listing = pick.split("/")[0] || listings.data?.[0]?.name || "";
  const detail = useData({
    queryKey: ["component-preview-listing", listing],
    queryFn: () => getListing(listing),
    enabled: !!listing,
  });
  const images =
    detail.data?.media.flatMap((image) => (typeof image !== "string" && image.id ? [image] : [])) ??
    [];
  const entry = images.find((image) => image.id === pick.split("/")[1])?.id ?? images[0]?.id ?? "";
  const data = useData({
    queryKey: ["layer-context", listing, entry],
    queryFn: () => getLayerContext(listing, entry),
    enabled: !!entry,
  });
  const choose = (value: string) => {
    setPick(value);
    try {
      localStorage.setItem(PREVIEW, value);
    } catch {
      // Preview context is browser state, so storage failure can safely forget it.
    }
  };
  const picker = (
    <span className="inline-flex items-center gap-2 text-sm">
      <label className="inline-flex items-center gap-2">
        Preview on:
        <select
          aria-label="Preview listing"
          className="sample-picker max-w-[180px]"
          value={listing}
          onChange={(event) => choose(event.target.value)}
        >
          {!listings.data?.length && <option value="">No listings</option>}
          {listings.data?.map((row) => (
            <option key={row.name} value={row.name}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      <select
        aria-label="Preview image"
        className="sample-picker max-w-[180px]"
        value={entry}
        onChange={(event) => choose(`${listing}/${event.target.value}`)}
      >
        {!images.length && <option value="">No mockup images</option>}
        {images.map((image, index) => (
          <option key={image.id} value={image.id}>
            {index + 1} · {image.template} · {image.colour}
          </option>
        ))}
      </select>
      {(data.error || detail.error || listings.error) && (
        <ErrorText>
          {data.error?.message || detail.error?.message || listings.error?.message}
        </ErrorText>
      )}
    </span>
  );
  return {
    data: data.data ?? { context: {}, assets: {} },
    picker,
    pending: !!entry && data.isPending,
  };
}
