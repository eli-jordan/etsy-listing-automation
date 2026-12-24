import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { Link } from "react-router-dom";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { useEditorLinks } from "../editorUrls";
import { canFlag, hasFlag } from "../reviewRules";
import { Flag } from "./Flag";

/** The look of what lies on an image or beside it, without a colour. */
export const PILL =
  "inline-flex min-h-[30px] items-center gap-[6px] rounded-pill border-0 px-[11px] py-[3px] whitespace-nowrap [box-shadow:0_1px_3px_rgb(32_30_29/14%)] [font:600_var(--text-md)/1.3_var(--font-body)]";

/** The same on the images' own cream. */
export const PLAIN = "bg-[rgb(255_254_251/94%)] text-text";

/** What can be done about the image being looked at. Nothing for one every listing has: it is
 * changed in the template, for all of them. */
export function ImageTools({
  listing,
  image,
  onFlag,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  onFlag: (id: string) => void;
}) {
  const editor = useEditorLinks(listing, image.id);
  if (!canFlag(image)) return null;
  return (
    <div className="flex flex-none gap-[6px]">
      {image.editable && editor.image !== null && (
        <Link
          to={editor.image}
          onClick={editor.remember}
          title="Edit this image"
          className={`${PILL} ${PLAIN} no-underline hover:text-accent-600`}
        >
          <PencilSimpleIcon weight="bold" className="flex-none" aria-hidden="true" />
          Edit
        </Link>
      )}
      <Flag on={hasFlag(listing, image.id)} onFlag={() => onFlag(image.id)} className={PILL} />
    </div>
  );
}
