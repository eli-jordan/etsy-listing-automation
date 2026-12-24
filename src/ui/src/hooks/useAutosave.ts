import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createListing,
  describeListingDraft,
  getListing,
  patchListing,
  renameListing,
} from "../api/listings";
import { listingDocument } from "../pages/editor/listingDocument";
import type { ListingDetail } from "../types";
import { type AutosaveTransport, type AutosaveView, ListingAutosave } from "./listingAutosave";

export const LISTING_TRANSPORT: AutosaveTransport = {
  document: (detail) => listingDocument(detail),
  describe: (candidate) => describeListingDraft(candidate),
  create: async (name, candidate) => {
    const fresh = await createListing({ name, document: candidate });
    if (fresh.name === "") return { saved: false, issues: null, field_errors: fresh.field_errors };
    return { saved: true, detail: fresh };
  },
  save: async (name, patch, _candidate, gallery) => {
    const fresh = await patchListing(name, patch, gallery);
    if (Object.keys(fresh.field_errors ?? {}).length > 0) {
      return { saved: false, issues: null, field_errors: fresh.field_errors };
    }
    return { saved: true, detail: fresh };
  },
  read: getListing,
  rename: (from, to) => renameListing(from, to),
};

export interface UseAutosave
  extends
    AutosaveView,
    Pick<
      ListingAutosave,
      "update" | "adopt" | "refresh" | "loadGallery" | "flush" | "commitName" | "snapshot"
    > {}

export function useAutosave(
  name: string | null,
  initial: ListingDetail,
  options: {
    onNamed?: (name: string, fresh: ListingDetail) => void;
    transport?: AutosaveTransport;
  } = {},
): UseAutosave {
  const [autosave] = useState(
    () => new ListingAutosave(name, initial, options.transport ?? LISTING_TRANSPORT),
  );
  const view = useSyncExternalStore(autosave.subscribe, autosave.snapshot);
  const { onNamed } = options;

  useEffect(() => autosave.connect(onNamed), [autosave, onNamed]);
  useEffect(() => () => void autosave.flush(), [autosave]);

  return {
    ...view,
    update: autosave.update,
    adopt: autosave.adopt,
    refresh: autosave.refresh,
    loadGallery: autosave.loadGallery,
    flush: autosave.flush,
    commitName: autosave.commitName,
    snapshot: autosave.snapshot,
  };
}
