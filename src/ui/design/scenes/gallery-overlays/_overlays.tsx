// The overlay pieces both directions share: the mockup with its overlays drawn on top, the
// overlay list and Polaroid form, the image picker and the upload name-clash prompt.
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ImageBrokenIcon } from "@phosphor-icons/react/dist/csr/ImageBroken";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { useState } from "react";
import { Alert } from "../../../src/components/ui/Alert";
import { Dialog } from "../../../src/components/ui/Dialog";
import { Menu, MenuItem } from "../../../src/components/ui/Menu";
import { Segmented } from "../../../src/components/ui/Segmented";
import { Tabs } from "../../../src/components/ui/Tabs";
import {
  CORNERS,
  LIBRARY,
  OWN_FILES,
  SAMPLES,
  STOCK_LIBRARY,
  TEMPLATES,
  fileUrl,
  polaroid,
  resolveImage,
  type Entry,
  type Fit,
  type ImageRef,
  type LibraryFile,
  type Polaroid,
} from "./_data";

const TILT = { "bottom-right": 4, "top-right": -3, "bottom-left": -4, "top-left": 3 } as const;

/** One Polaroid, drawn in the mockup's own units so it scales with the picture. */
export function PolaroidCard({ overlay }: { overlay: Polaroid }) {
  const { url } = resolveImage(overlay.image);
  const [v, h] = overlay.corner.split("-");
  return (
    <span
      className="go-pol"
      style={{ [v]: "3.4cqw", [h]: "3.4cqw", transform: `rotate(${TILT[overlay.corner]}deg)` }}
    >
      <span className={`go-pol__win${overlay.fit === "whole" ? " go-pol__win--whole" : ""}`}>
        {url ? (
          <img src={url} alt="" />
        ) : (
          <span className="go-pol__gone">
            <ImageBrokenIcon weight="bold" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="go-pol__cap">{overlay.caption}</span>
    </span>
  );
}

/** A gallery entry's picture: a mockup (template photo, the sample's proof, the overlays in
 * paint order) or a plain file. */
export function Picture({ entry, className = "" }: { entry: Entry; className?: string }) {
  if (entry.kind === "file") {
    return (
      <span className={`go-mock ${className}`}>
        <img src={fileUrl(entry.ref)} alt="" />
      </span>
    );
  }
  const t = TEMPLATES[entry.template];
  const proof = SAMPLES.find((s) => s.id === entry.sample.id)?.proofs.find((p) => p.id === entry.sample.proof);
  const [x, y, w] = t.box;
  return (
    <span className={`go-mock go-mock--${entry.colour} ${className}`}>
      <span className="go-mock__scene">
        <img src={t.photo} alt="" />
        <span className="go-mock__tint" />
        {proof && <img className="go-mock__art" src={proof.url} alt="" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%` }} />}
      </span>
      {entry.overlays.map((o, i) => (
        <PolaroidCard key={i} overlay={o} />
      ))}
    </span>
  );
}

/** The image field: what the overlay shows and where it comes from. */
function ImageField({ image, onChange, broken }: { image: ImageRef | null; onChange: () => void; broken?: boolean }) {
  const r = resolveImage(image);
  return (
    <div className={`go-imgfield${broken ? " go-imgfield--broken" : ""}`}>
      <span className="go-imgfield__thumb">{r.url ? <img src={r.url} alt="" /> : <ImageBrokenIcon aria-hidden="true" />}</span>
      <span className="min-w-0 flex-1">
        <strong className="block text-sm truncate">{r.label}</strong>
        <span className="block text-2xs text-ink-soft">{broken ? "Removed: choose another image" : r.source}</span>
      </span>
      <button type="button" className={broken ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"} onClick={onChange}>
        {image === null || broken ? "Choose…" : "Change…"}
      </button>
    </div>
  );
}

/** One Polaroid's settings, the form the overlay type declares. */
export function PolaroidForm({
  overlay,
  onChange,
  onPickImage,
  sharesCorner = false,
}: {
  overlay: Polaroid;
  onChange: (next: Polaroid) => void;
  onPickImage: () => void;
  /** Another overlay on this image already sits in the chosen corner. */
  sharesCorner?: boolean;
}) {
  const broken = overlay.image !== null && resolveImage(overlay.image).url === null;
  return (
    <div className="go-form">
      <div className="go-field">
        <span className="go-label">Image</span>
        <ImageField image={overlay.image} onChange={onPickImage} broken={broken} />
      </div>
      <label className="go-field">
        <span className="go-label">Caption</span>
        <input
          className="input go-caption-input"
          value={overlay.caption}
          placeholder="No caption"
          maxLength={24}
          onChange={(e) => onChange({ ...overlay, caption: e.target.value })}
        />
        <span className="hint">Handwritten under the photo. About 20 characters fit.</span>
      </label>
      <div className="go-field">
        <span className="go-label">Corner</span>
        <div className="go-corners" role="radiogroup" aria-label="Corner">
          {CORNERS.map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={overlay.corner === c.value}
              className={overlay.corner === c.value ? "go-corner go-corner--on" : "go-corner"}
              onClick={() => onChange({ ...overlay, corner: c.value })}
            >
              <span className={`go-corner__glyph go-corner__glyph--${c.value}`} aria-hidden="true">
                <span />
              </span>
              {c.label}
            </button>
          ))}
        </div>
        {sharesCorner && <span className="hint">Another overlay is already in this corner; they'll overlap.</span>}
      </div>
      <div className="go-field">
        <span className="go-label">Fit</span>
        <Segmented<Fit>
          label="Fit"
          value={overlay.fit}
          onChange={(fit) => onChange({ ...overlay, fit })}
          options={[
            { value: "fill", label: "Fill" },
            { value: "whole", label: "Whole" },
          ]}
        />
        <span className="hint">
          {overlay.fit === "fill" ? "Crops the image to the square window." : "Shows all of it, on the card colour."}
        </span>
      </div>
    </div>
  );
}

/** The list of a picture's overlays in paint order, the selected one open as its form. */
export function OverlayList({
  overlays,
  selected,
  onSelect,
  onChange,
  onPickImage,
  defaultImage,
}: {
  overlays: Polaroid[];
  selected: number | null;
  onSelect: (i: number | null) => void;
  onChange: (next: Polaroid[]) => void;
  onPickImage: (i: number) => void;
  /** What a new Polaroid starts with: the entry's sample photo on a custom listing. */
  defaultImage: ImageRef | null;
}) {
  const [menu, setMenu] = useState(false);
  const set = (i: number, o: Polaroid) => onChange(overlays.map((x, j) => (j === i ? o : x)));
  const move = (i: number, to: number) => {
    const next = [...overlays];
    const [o] = next.splice(i, 1);
    next.splice(to, 0, o);
    onChange(next);
    onSelect(to);
  };
  return (
    <div className="go-list">
      {overlays.length === 0 && <p className="text-sm text-ink-soft m-0">No overlays. The mockup shows as it is.</p>}
      {overlays.map((o, i) => {
        const r = resolveImage(o.image);
        const open = selected === i;
        const broken = o.image !== null && r.url === null;
        return (
          <div key={i} className={`go-row${open ? " go-row--open" : ""}${broken ? " go-row--broken" : ""}`}>
            <div className="go-row__head">
              <button type="button" className="go-row__pick" aria-expanded={open} onClick={() => onSelect(open ? null : i)}>
                <span className="go-row__thumb">{r.url ? <img src={r.url} alt="" /> : <ImageBrokenIcon aria-hidden="true" />}</span>
                <span className="min-w-0 flex-1 text-left">
                  <strong className="block text-sm">Polaroid</strong>
                  <span className="block text-2xs text-ink-soft truncate">
                    {broken ? "Image removed" : r.label} · {CORNERS.find((c) => c.value === o.corner)?.label.toLowerCase()}
                  </span>
                </span>
              </button>
              <button type="button" className="btn-icon go-row__btn" aria-label="Paint earlier" disabled={i === 0} onClick={() => move(i, i - 1)}>
                <ArrowUpIcon aria-hidden="true" />
              </button>
              <button type="button" className="btn-icon go-row__btn" aria-label="Paint later" disabled={i === overlays.length - 1} onClick={() => move(i, i + 1)}>
                <ArrowDownIcon aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn-icon go-row__btn"
                aria-label="Remove this overlay"
                onClick={() => {
                  onChange(overlays.filter((_, j) => j !== i));
                  onSelect(null);
                }}
              >
                <TrashIcon aria-hidden="true" />
              </button>
            </div>
            {open && <PolaroidForm overlay={o} onChange={(n) => set(i, n)} onPickImage={() => onPickImage(i)} />}
          </div>
        );
      })}
      <div className="relative">
        <button type="button" className="btn btn-secondary btn-sm" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <PlusIcon weight="bold" aria-hidden="true" /> Add overlay
        </button>
        {menu && (
          <Menu className="absolute left-0 top-[calc(100%+4px)] z-20 w-[300px]">
            <MenuItem
              onClick={() => {
                onChange([...overlays, polaroid(defaultImage, "bottom-right")]);
                onSelect(overlays.length);
                setMenu(false);
              }}
            >
              <span className="flex gap-2 items-start text-left">
                <CameraIcon size={18} aria-hidden="true" className="mt-[2px] flex-none" />
                <span>
                  <strong className="block">Polaroid</strong>
                  <span className="block text-2xs text-ink-soft whitespace-normal">One image on a tilted white card, with an optional handwritten caption</span>
                </span>
              </span>
            </MenuItem>
          </Menu>
        )}
      </div>
      {overlays.length > 1 && <span className="hint">Painted top to bottom: the last one sits on top.</span>}
    </div>
  );
}

type PickerTab = "photos" | "proofs" | "library" | "upload";

function Choice({ url, label, sub, on, onPick }: { url: string; label: string; sub?: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" className={on ? "go-choice go-choice--on" : "go-choice"} aria-pressed={on} onClick={onPick}>
      <span className="go-choice__face">
        <img src={url} alt="" />
      </span>
      <span className="go-choice__label">{label}</span>
      {sub && <span className="go-choice__sub">{sub}</span>}
    </button>
  );
}

const same = (a: ImageRef | null, b: ImageRef) => JSON.stringify(a) === JSON.stringify(b);

/** Where an overlay's image comes from. A stock listing has no samples, so only the library
 * and Upload show. */
export function ImagePicker({
  custom = true,
  current,
  tab: initialTab,
  onPick,
  onClose,
  onUpload,
  goto,
}: {
  /** Shared frames walk to sibling frames instead of opening dialogs in place. */
  goto?: { pick?: string; upload?: string; cancel?: string };
  custom?: boolean;
  current: ImageRef | null;
  tab?: PickerTab;
  onPick: (image: ImageRef) => void;
  onClose: () => void;
  /** Upload new with a name common-media/ already has. */
  onUpload: () => void;
}) {
  const [tab, setTab] = useState<PickerTab>(initialTab ?? (custom ? "photos" : "library"));
  const [chosen, setChosen] = useState<ImageRef | null>(current);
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
  const own = custom ? OWN_FILES : STOCK_LIBRARY;
  const fileChoices = (files: LibraryFile[]) =>
    files.map((f) => {
      const ref: ImageRef = { kind: "file", ref: f.ref };
      return <Choice key={f.ref} url={f.url} label={f.name} on={same(chosen, ref)} onPick={() => setChosen(ref)} />;
    });
  return (
    <Dialog title="Choose the Polaroid's image" onClose={onClose} closeButton className="go-picker">
      <Tabs<PickerTab> label="Image source" tabs={tabs} value={tab} onChange={setTab} />
      {!custom && <p className="hint m-0">Sample photos and proofs are only on custom listings.</p>}
      <div className="go-picker__body">
        {tab === "photos" && (
          <>
            <p className="hint m-0">A sample's photo follows the sample: replace the photo and this image updates.</p>
            <div className="go-grid">
              {SAMPLES.map((s) => {
                const ref: ImageRef = { kind: "sample-photo", sample: s.id };
                return s.photo ? <Choice key={s.id} url={s.photo} label={s.label} sub={s.id} on={same(chosen, ref)} onPick={() => setChosen(ref)} /> : null;
              })}
            </div>
          </>
        )}
        {tab === "proofs" && (
          <>
            {SAMPLES.filter((s) => s.proofs.length > 0).map((s) => (
              <div key={s.id} className="go-group">
                <span className="go-group__label">{s.label}</span>
                <div className="go-grid">
                  {s.proofs.map((p) => {
                    const ref: ImageRef = { kind: "sample-proof", sample: s.id, proof: p.id };
                    return <Choice key={p.id} url={p.url} label={`Proof ${p.id}`} sub={p.model} on={same(chosen, ref)} onPick={() => setChosen(ref)} />;
                  })}
                </div>
              </div>
            ))}
            <p className="hint m-0">
              {SAMPLES.filter((s) => s.proofs.length === 0)
                .map((s) => s.label.split(" (")[0])
                .join(", ")}{" "}
              have no proofs yet.
            </p>
          </>
        )}
        {tab === "library" && (
          <>
            <label className="locator__search">
              <MagnifyingGlassIcon className="locator__glass" weight="bold" aria-hidden="true" />
              <input className="input" placeholder="Search files" aria-label="Search files" />
            </label>
            <div className="go-group">
              <span className="go-group__label">This listing</span>
              <div className="go-grid">{fileChoices(own)}</div>
            </div>
            <div className="go-group">
              <span className="go-group__label">Shared · common-media</span>
              <div className="go-grid">{fileChoices(LIBRARY)}</div>
            </div>
          </>
        )}
        {tab === "upload" && (
          <div className="go-upload">
            <div className="go-drop">
              <UploadSimpleIcon size={28} aria-hidden="true" />
              <strong>Drop an image here</strong>
              <span className="text-sm text-ink-soft">or</span>
              <span className="btn btn-secondary btn-sm">Choose a file…</span>
            </div>
            <div className="go-picked">
              <img src={LIBRARY[4].url} alt="" />
              <label className="go-field flex-1">
                <span className="go-label">Save as</span>
                <input className="input" defaultValue="your-photo-here.png" />
                <span className="hint">Saved to common-media/, so any listing can use it.</span>
              </label>
            </div>
          </div>
        )}
      </div>
      <div className="go-dialog-actions">
        <button type="button" className="btn btn-ghost" data-goto={goto?.cancel} onClick={onClose}>
          Cancel
        </button>
        {tab === "upload" ? (
          <button type="button" className="btn btn-primary" data-goto={goto?.upload} onClick={onUpload}>
            Upload and use
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={chosen === null} data-goto={goto?.pick} onClick={() => chosen && onPick(chosen)}>
            Use this image
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** Upload new under a name common-media/ already has. */
export function ClashDialog({
  onCancel,
  onOverwrite,
  onRename,
  goto,
}: {
  onCancel: () => void;
  onOverwrite: () => void;
  onRename: () => void;
  goto?: { cancel: string; done: string };
}) {
  return (
    <Dialog title="Replace your-photo-here.png?" onClose={onCancel} className="go-clash">
      <p className="m-0">common-media/ already has an image with this name.</p>
      <div className="go-clash__pair">
        <figure>
          <img src={LIBRARY[4].url} alt="" />
          <figcaption className="text-2xs text-ink-soft">In common-media now</figcaption>
        </figure>
        <figure>
          <img src={SAMPLES[4].photo ?? ""} alt="" />
          <figcaption className="text-2xs text-ink-soft">Your upload</figcaption>
        </figure>
      </div>
      <Alert tone="warn">
        <span>
          Overwriting changes this image on every listing that uses it: <strong>3 listings</strong> (custom-metal-guitar-pet,
          custom-western-pet, custom-pet-portrait-mug).
        </span>
      </Alert>
      <div className="go-dialog-actions">
        <button type="button" className="btn btn-ghost" data-goto={goto?.cancel} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-secondary" data-goto={goto?.done} onClick={onRename}>
          Save as your-photo-here-2.png
        </button>
        <button type="button" className="btn btn-danger" data-goto={goto?.done} onClick={onOverwrite}>
          Overwrite
        </button>
      </div>
    </Dialog>
  );
}
