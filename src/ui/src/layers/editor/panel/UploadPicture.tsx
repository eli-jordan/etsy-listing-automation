import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { useRef, useState } from "react";
import {
  type NameTaken,
  nameTakenOf,
  uploadCommonMedia,
  uploadSticker,
} from "../../../api/layerAssets";
import { ErrorText } from "../../../components/ui/ErrorText";
import { queryClient } from "../../../shell/query";
import { assetsChanged } from "../assetVersion";
import { asPng } from "../svgPng";

interface Destination {
  label: string;
  button: string;
  accept: string;
  /** Makes the file sent from the one chosen. */
  prepare?: (file: File) => Promise<File>;
  /** Answers the uploaded picture's value. */
  send: (file: File, options: { overwrite: boolean }) => Promise<string>;
}

const DESTINATIONS: Record<"common-media" | "stickers", Destination> = {
  "common-media": {
    label: "Upload picture",
    button: "Upload",
    accept: "image/png,image/jpeg",
    send: async (file, options) => (await uploadCommonMedia(file, options)).ref,
  },
  stickers: {
    label: "Upload sticker",
    button: "Upload SVG or PNG",
    accept: ".svg,image/svg+xml,image/png",
    prepare: asPng,
    send: async (file, options) => (await uploadSticker(file, options)).src,
  },
};

export function UploadPicture({
  onPick,
  to = "common-media",
}: {
  onPick: (src: string) => void;
  to?: keyof typeof DESTINATIONS;
}) {
  const { label, button, accept, prepare, send } = DESTINATIONS[to];
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [collision, setCollision] = useState<{ file: File; taken: NameTaken } | null>(null);
  const upload = async (chosen: File, overwrite = false) => {
    let file = chosen;
    setBusy(true);
    setError("");
    setCollision(null);
    try {
      if (prepare) file = await prepare(chosen);
      const src = await send(file, { overwrite });
      assetsChanged();
      await queryClient.invalidateQueries({ queryKey: [to] });
      onPick(src);
    } catch (exc) {
      const taken = nameTakenOf(exc);
      if (taken) setCollision({ file, taken });
      else setError(exc instanceof Error ? exc.message : String(exc));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={label}
        className="hidden"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
      <button
        type="button"
        className="btn btn-secondary btn-sm editor-upload"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <UploadSimpleIcon aria-hidden="true" />
        {busy ? "Uploading…" : button}
      </button>
      {error && <ErrorText>{error}</ErrorText>}
      {collision && (
        <div
          className="flex flex-col gap-2 rounded-md border border-divider p-3 text-sm"
          role="group"
          aria-label="Picture name taken"
        >
          <p>{collision.taken.name} already holds another picture.</p>
          {collision.taken.usedBy.length > 0 && (
            <p>Used by listings: {collision.taken.usedBy.join(", ")}.</p>
          )}
          {collision.taken.components.length > 0 && (
            <p>
              Used by graphic components: {collision.taken.components.join(", ")}. Replacing it
              changes their copies too.
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() =>
              void upload(
                new File([collision.file], collision.taken.suggestion, {
                  type: collision.file.type,
                }),
              )
            }
          >
            Use {collision.taken.suggestion}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => void upload(collision.file, true)}
          >
            Replace {collision.taken.name}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCollision(null)}>
            Cancel
          </button>
        </div>
      )}
    </>
  );
}
