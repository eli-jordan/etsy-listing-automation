import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { type DragEvent, useRef, useState } from "react";
import { styleReferenceUrl, uploadStyleReference } from "../../../api/customListings";
import { ZoomImage } from "../../../components/ZoomImage";
import { GROWS } from "../../../phone/GlassDetail";
import { errorMessage } from "../../../errors";
import { DROP, FIELD, LABEL, OVER, VAR } from "./ui";
import { ErrorText } from "../../../components/ui/ErrorText";

const IMAGE_TYPES = ["image/png", "image/jpeg"];

/** The style reference: the image with **Replace** and **Remove**, or a drop zone. An image
 * dropped anywhere on it uploads, in either state. The upload stores the file; `onChange` saves
 * the ref into `custom.style_reference`. */
export function StyleReference({
  listing,
  value,
  onChange,
}: {
  /** Empty for the unsaved draft, which has no folder to keep the file in. */
  listing: string;
  value: string | null;
  onChange: (ref: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const named = listing !== "";
  const accepting = named && !busy;

  async function upload(file: File | undefined) {
    if (file === undefined || !named) return;
    setBusy(true);
    setError("");
    try {
      onChange(await uploadStyleReference(listing, file));
      setVersion((v) => v + 1);
    } catch (exc) {
      setError(errorMessage(exc, "The upload failed"));
    } finally {
      setBusy(false);
    }
  }

  // The wrapper takes the drop, not the button inside it: a drop target must cancel both
  // dragenter and dragover, and dragenter/dragleave fire for every child the pointer crosses.
  const dropTarget = {
    onDragEnter(event: DragEvent) {
      if (!accepting) return;
      event.preventDefault();
      depth.current += 1;
      setOver(true);
    },
    onDragOver(event: DragEvent) {
      if (!accepting) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave() {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    },
    onDrop(event: DragEvent) {
      event.preventDefault();
      depth.current = 0;
      setOver(false);
      if (!accepting) return;
      const file = event.dataTransfer.files[0];
      if (file === undefined) {
        setError(
          "That drop had no image file. Save the image to your computer, then drop it here.",
        );
      } else if (!IMAGE_TYPES.includes(file.type)) {
        setError(`${file.name} isn't a PNG or JPG.`);
      } else {
        void upload(file);
      }
    },
  };

  return (
    <div className={over ? OVER : undefined} {...dropTarget}>
      <span className={LABEL}>Style reference</span>
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        hidden
        aria-label="Upload a style reference"
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {value !== null && named ? (
        <div className="flex items-start gap-3 [&_img]:h-[84px] [&_img]:w-[84px] [&_img]:flex-none [&_img]:rounded-sm [&_img]:bg-[#fd01fc] [&_img]:object-contain">
          <ZoomImage
            full={styleReferenceUrl(listing, value, version)}
            preview={styleReferenceUrl(listing, value, version, "editor")}
            placeholder={styleReferenceUrl(listing, value, version, "thumbnail")}
            label="the style reference"
          >
            <img
              src={styleReferenceUrl(listing, value, version, "thumbnail")}
              alt="Style reference"
            />
          </ZoomImage>
          <div className="flex min-w-0 flex-col gap-[6px]">
            <span className="text-md font-semibold">{value.split("/").pop()}</span>
            <span className="hint block">
              No lettering in the image. Describe lettering in the brief.
            </span>
            <div className="flex flex-wrap gap-[6px]">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                <UploadSimpleIcon aria-hidden="true" /> Replace
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={`${DROP} p-4`}
          disabled={!named || busy}
          onClick={() => input.current?.click()}
        >
          <ImageSquareIcon aria-hidden="true" />
          <strong>{busy ? "Uploading…" : "Drop an image here or click to upload"}</strong>
          <span>
            {named
              ? "PNG or JPG. One finished design in this style, with no lettering."
              : "Name the listing to upload a reference."}
          </span>
        </button>
      )}
      {error && <ErrorText className="mt-[6px]">{error}</ErrorText>}
    </div>
  );
}

export function BriefField({
  value,
  onChange,
  onBlur,
}: {
  value: string;
  onChange: (brief: string) => void;
  onBlur: () => void;
}) {
  return (
    <div className={FIELD}>
      <label htmlFor="le-brief">Style brief</label>
      <textarea
        id="le-brief"
        className={`input resize-y ${GROWS}`}
        rows={5}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
      />
      <span className="hint block">
        Describe how this style looks. Use <code className={VAR}>{"{subject}"}</code> for
        what&apos;s in the buyer&apos;s photo and <code className={VAR}>{"{name}"}</code> for their
        text.
      </span>
    </div>
  );
}
