import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { type DragEvent, useState } from "react";
import { ApiError } from "../../api/client";
import { uploadCommonMedia } from "../../api/files";
import { Alert } from "../../components/ui/Alert";
import { Dialog } from "../../components/ui/Dialog";
import { ErrorText } from "../../components/ui/ErrorText";
import { Tabs } from "../../components/ui/Tabs";
import { errorMessage } from "../../errors";
import { useFilePreview } from "../../hooks/useFilePreview";
import { pictureFor } from "../../media";
import { queryClient } from "../../shell/query";
import type { MediaFileSummary } from "../../types";
import { DROP, OVER } from "./customisation/ui";
import {
  type ImageSources,
  type OverlayImage,
  choiceClass,
  hasImage,
  overlayPicture,
  noProofsYet,
} from "./overlayImages";

type PickerTab = "photos" | "proofs" | "library" | "upload";

const same = (a: OverlayImage, b: OverlayImage) => JSON.stringify(a) === JSON.stringify(b);

/** **Choose the Polaroid's image**. A stock listing has
 * no samples, so it offers only the library and Upload new. */
export function ImagePicker({
  sources,
  current,
  onPick,
  onClose,
}: {
  sources: ImageSources;
  current: OverlayImage;
  onPick: (image: OverlayImage) => void;
  onClose: () => void;
}) {
  const custom = sources.samples !== undefined;
  const [tab, setTab] = useState<PickerTab>(custom ? "photos" : "library");
  const [chosen, setChosen] = useState(current);
  const [search, setSearch] = useState("");
  const tabs = [
    ...(custom
      ? [
          { id: "photos" as const, label: "Sample photos" },
          { id: "proofs" as const, label: "Sample proofs" },
        ]
      : []),
    { id: "library" as const, label: "Media library" },
    { id: "upload" as const, label: "Upload new" },
  ];
  const choice = (image: OverlayImage, key: string, name?: string, sub?: string) => {
    const picture = overlayPicture(image, sources);
    const on = same(chosen, image);
    return (
      <button
        key={key}
        type="button"
        className={choiceClass(on)}
        aria-pressed={on}
        aria-label={name}
        onClick={() => setChosen(image)}
      >
        {picture.url && <img src={picture.url} alt="" />}
        <span className="max-w-full truncate">{picture.label}</span>
        {sub && <span className="text-2xs text-ink-soft">{sub}</span>}
      </button>
    );
  };
  const files = (sources.files ?? []).filter(
    (f) => f.kind === "image" && f.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const group = (label: string, shown: MediaFileSummary[]) =>
    shown.length > 0 && (
      <div className="flex flex-col gap-1">
        <span className="eyebrow">{label}</span>
        <div className="flex flex-wrap gap-2">
          {shown.map((f) => choice({ ref: f.ref }, f.ref, f.name))}
        </div>
      </div>
    );
  const samples = sources.samples ?? [];
  return (
    <Dialog
      title="Choose the Polaroid's image"
      onClose={onClose}
      closeButton
      className="image-picker"
    >
      <Tabs<PickerTab> label="Image source" tabs={tabs} value={tab} onChange={setTab} />
      {!custom && <p className="hint m-0">Sample photos and proofs are only on custom listings.</p>}
      <div className="flex min-h-[380px] flex-col gap-3 overflow-y-auto">
        {tab === "photos" && (
          <>
            <p className="hint m-0">
              A sample&apos;s photo follows the sample: replace the photo and this image updates.
            </p>
            <div className="flex flex-wrap gap-2">
              {samples
                .filter((s) => sources.photo(s))
                .map((s) => choice({ sample_photo: s.id }, s.id, s.label, s.id))}
            </div>
          </>
        )}
        {tab === "proofs" && (
          <>
            {samples
              .filter((s) => s.proofs.length > 0)
              .map((s) => (
                <div key={s.id} className="flex flex-col gap-1">
                  <span className="eyebrow">{s.label}</span>
                  <div className="flex flex-wrap gap-2">
                    {s.proofs.map((p, k) =>
                      choice(
                        { sample_proof: { id: s.id, proof: p.id } },
                        p.id,
                        `${s.label} · Proof ${k + 1}`,
                      ),
                    )}
                  </div>
                </div>
              ))}
            {samples.some((s) => s.proofs.length === 0) && (
              <p className="hint m-0">
                {noProofsYet(samples.filter((s) => s.proofs.length === 0).map((s) => s.label))}
              </p>
            )}
          </>
        )}
        {tab === "library" && (
          <>
            <label className="locator__search">
              <MagnifyingGlassIcon className="locator__glass" weight="bold" aria-hidden="true" />
              <input
                className="input"
                placeholder="Search files"
                aria-label="Search files"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {group(
              "This listing",
              files.filter((f) => f.ref.startsWith("./")),
            )}
            {group(
              "Shared · common-media",
              files.filter((f) => !f.ref.startsWith("./")),
            )}
          </>
        )}
        {tab === "upload" && <UploadNew onUploaded={onPick} onCancel={onClose} />}
      </div>
      {tab !== "upload" && (
        <Actions
          label="Use this image"
          disabled={!hasImage(chosen)}
          onCancel={onClose}
          onDo={() => onPick(chosen)}
        />
      )}
    </Dialog>
  );
}

/** A dialog's footer: Cancel, and the one thing it does. */
export function Actions({
  label,
  disabled,
  onCancel,
  onDo,
}: {
  label: string;
  disabled: boolean;
  onCancel: () => void;
  onDo: () => void;
}) {
  return (
    <div className="flex justify-end gap-2">
      <button type="button" className="btn btn-ghost" onClick={onCancel}>
        Cancel
      </button>
      <button type="button" className="btn btn-primary" disabled={disabled} onClick={onDo}>
        {label}
      </button>
    </div>
  );
}

const PICTURE_TYPES = ["image/png", "image/jpeg"];

interface Clash {
  name: string;
  suggestion: string;
  usedBy: number;
}

/** **Upload new**: the file goes to `common-media/` under its **Save as** name. A name a
 * different picture holds opens the clash prompt rather than replacing it. */
function UploadNew({
  onUploaded,
  onCancel,
}: {
  onUploaded: (image: OverlayImage) => void;
  onCancel: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [over, setOver] = useState(false);
  const [clash, setClash] = useState<Clash | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = useFilePreview(file);

  const pick = (picked: File | undefined) => {
    if (!picked || !PICTURE_TYPES.includes(picked.type)) return;
    setFile(picked);
    setName(picked.name);
  };

  async function upload(as: string, overwrite = false) {
    if (!file) return;
    setBusy(true);
    setError("");
    setClash(null);
    try {
      const saved = await uploadCommonMedia(file, as, overwrite);
      void queryClient.invalidateQueries({ queryKey: ["common-media"] });
      onUploaded({ ref: saved.ref });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.suggestion !== null)
        setClash({ name: as, suggestion: e.suggestion, usedBy: e.usedBy ?? 0 });
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div
        className={`${DROP} p-[28px] ${over ? OVER : ""}`.trimEnd()}
        onDragOver={(e: DragEvent) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files[0]);
        }}
      >
        <UploadSimpleIcon aria-hidden="true" />
        <strong>Drop an image here</strong>
        <span>or</span>
        <label className="btn btn-secondary btn-sm">
          Choose a file…
          <input
            type="file"
            hidden
            accept={PICTURE_TYPES.join(",")}
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </label>
      </div>
      {file && (
        <div className="flex items-start gap-3">
          {preview && <img className="size-[96px] rounded-sm object-cover" src={preview} alt="" />}
          <div className="flex flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-bold">Save as</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <span className="hint">Saved to common-media/, so any listing can use it.</span>
          </div>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <Actions
        label="Upload and use"
        disabled={!file || !name.trim() || busy}
        onCancel={onCancel}
        onDo={() => void upload(name.trim())}
      />
      {clash && (
        <ClashDialog
          clash={clash}
          upload={preview}
          onCancel={() => setClash(null)}
          onRename={() => void upload(clash.suggestion)}
          onOverwrite={() => void upload(clash.name, true)}
        />
      )}
    </>
  );
}

const CLASH_IMAGE = "block size-[140px] rounded-sm object-cover";

/** Upload new under a name `common-media/` already has. */
function ClashDialog({
  clash,
  upload,
  onCancel,
  onRename,
  onOverwrite,
}: {
  clash: Clash;
  upload: string | null;
  onCancel: () => void;
  onRename: () => void;
  onOverwrite: () => void;
}) {
  const listings = `${clash.usedBy} ${clash.usedBy === 1 ? "listing" : "listings"}`;
  return (
    <Dialog title={`Replace ${clash.name}?`} onClose={onCancel} className="upload-clash">
      <p className="m-0">common-media/ already has an image with this name.</p>
      <div className="flex gap-3">
        <figure className="m-0">
          <img
            className={CLASH_IMAGE}
            src={pictureFor(`common-media/${clash.name}`, null, "tile")}
            alt=""
          />
          <figcaption className="text-2xs text-ink-soft">In common-media now</figcaption>
        </figure>
        <figure className="m-0">
          {upload && <img className={CLASH_IMAGE} src={upload} alt="" />}
          <figcaption className="text-2xs text-ink-soft">Your upload</figcaption>
        </figure>
      </div>
      <Alert tone="warn">
        <span>
          Overwriting changes this image on every listing that uses it: <strong>{listings}</strong>.
        </span>
      </Alert>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" autoFocus onClick={onRename}>
          Save as {clash.suggestion}
        </button>
        <button type="button" className="btn btn-danger" onClick={onOverwrite}>
          Overwrite
        </button>
      </div>
    </Dialog>
  );
}
