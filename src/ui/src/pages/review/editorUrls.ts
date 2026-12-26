import { useNavigate, useParams } from "react-router-dom";
import type { ReviewListing, SetupPart } from "../../api/batches";
import { PHONE_QUERY, useMedia } from "../../phone/usePhone";
import { FIELD } from "../editor/wayBack";

/** A listing of the review opened in the editor, and where the editor's way back leads
 * (`editor/wayBack.ts` reads it). */
interface Opened {
  batch: string;
  listing: Pick<ReviewListing, "row" | "name">;
  /** The image that is looked at when the seller comes back. */
  image: string | null;
  /** It was opened on the last screen, and leads back there. */
  end?: boolean;
}

function urlOf({ batch, listing, image, end = false }: Opened, page = ""): string {
  const back = new URLSearchParams({
    review: `${batch}/${listing.row}`,
    ...(image !== null && { image }),
    ...(end && { end: "1" }),
  });
  return `/listings/${encodeURIComponent(listing.name)}${page}?${back.toString()}`;
}

/** *Full editor*: the whole listing. */
export const fullEditorUrl = (opened: Opened) => urlOf(opened);

/** *Edit*: the image in the listing's gallery, or on a phone its own page. */
export const imageEditorUrl = (opened: Opened & { image: string }, isPhone: boolean) =>
  urlOf(opened, isPhone ? `/images/${encodeURIComponent(opened.image)}` : "/images");

/** Where in the editor each part of a listing's setup is chosen. */
const CHOSEN_AT: Record<SetupPart, [page: string, field: string]> = {
  garment: ["/variants", `#${FIELD.garment}`],
  description: ["/details", `#${FIELD.description}`],
  pricing: ["/pricing", ""],
};

/** The editor's addresses for the listing and the image on screen. */
export function useEditorLinks(listing: ReviewListing, image: string | null) {
  const { id: batch = "", row } = useParams();
  const navigate = useNavigate();
  // The editor's own, which has its phone layout on fewer screens than the review.
  const isPhone = useMedia(PHONE_QUERY);
  const end = row === "end";
  const opened = { batch, listing, end };
  const chosen = (part: SetupPart) => {
    const [page, field] = CHOSEN_AT[part];
    return urlOf({ ...opened, image }, page) + field;
  };
  return {
    full: fullEditorUrl({ ...opened, image }),
    setup: {
      garment: chosen("garment"),
      description: chosen("description"),
      pricing: chosen("pricing"),
    },
    image: image === null ? null : imageEditorUrl({ ...opened, image }, isPhone),
    /** Before going to one of them: a listing's own address gets the image, so the browser's Back
     * finds it as the editor's way back does. */
    remember: () => {
      if (image === null || end) return;
      void navigate({ search: new URLSearchParams({ image }).toString() }, { replace: true });
    },
  };
}
