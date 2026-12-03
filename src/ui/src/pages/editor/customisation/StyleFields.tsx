import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { type DragEvent, useRef, useState } from "react";
import { styleReferenceUrl, uploadStyleReference } from "../../../api/customListings";

/** The style reference: the image with **Replace** and **Remove**, or a drop zone. The upload
 * stores the file; `onChange` saves the ref into `custom.style_reference`. */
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
  const named = listing !== "";

  async function upload(file: File | undefined) {
    if (file === undefined || !named) return;
    setBusy(true);
    setError("");
    try {
      onChange(await uploadStyleReference(listing, file));
      setVersion((v) => v + 1);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "The upload failed");
    } finally {
      setBusy(false);
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    void upload(event.dataTransfer.files[0]);
  }

  return (
    <div className="le-ref le-ref--sm">
      <span className="le-label">Style reference</span>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg"
        hidden
        aria-label="Upload a style reference"
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {value !== null && named ? (
        <div className="le-ref__filled">
          <img src={styleReferenceUrl(listing, value, version)} alt="Style reference" />
          <div className="le-ref__side">
            <span className="le-ref__file">{value.split("/").pop()}</span>
            <span className="le-help">
              No lettering in the image. Describe lettering in the brief.
            </span>
            <div className="le-ref__btns">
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
          className="le-drop"
          disabled={!named || busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={drop}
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
      {error && (
        <p className="le-error" role="alert">
          {error}
        </p>
      )}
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
    <div className="field le-field">
      <label htmlFor="le-brief">Style brief</label>
      <textarea
        id="le-brief"
        className="input le-brief"
        rows={5}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
      />
      <span className="le-help">
        Describe how this style looks. Use <code className="le-var">{"{subject}"}</code> for
        what&apos;s in the buyer&apos;s photo and <code className="le-var">{"{name}"}</code> for
        their text.
      </span>
    </div>
  );
}
