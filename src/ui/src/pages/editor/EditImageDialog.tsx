import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ImageBrokenIcon } from "@phosphor-icons/react/dist/csr/ImageBroken";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { type Sample, sampleFileUrl } from "../../api/samples";
import { Dialog } from "../../components/ui/Dialog";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { Segmented } from "../../components/ui/Segmented";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { mediaLabel, pictureFor } from "../../media";
import type { Overlay, TemplateMediaEntry } from "../../types";
import { Actions, ImagePicker } from "./ImagePicker";
import {
  type ImageSources,
  type OverlayImage,
  choiceClass,
  hasImage,
  overlayPicture,
  defaultFit,
  noProofsYet,
} from "./overlayImages";
import type { SampleChoice } from "./gallerySamples";
import { proofFile } from "./perOrder";

type Corner = Overlay["corner"];
type Fit = NonNullable<Overlay["fit"]>;

/** In reading order, so the 2×2 corner pad puts each corner where it lands on the image. */
const CORNERS: { value: Corner; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

const cornerLabel = (corner: Corner) => CORNERS.find((c) => c.value === corner)?.label ?? corner;

/** A Polaroid's Fit when it names none: Whole for a proof, Fill for anything else
 * (`core/config/overlays.py`'s `resolved_fit`). */
const fitOf = (o: Overlay): Fit => o.fit ?? defaultFit(o.image);

const MOVE = "btn-icon size-[30px] min-w-[30px] disabled:cursor-default disabled:opacity-35";
const THUMB =
  "gallery-thumb flex items-center justify-center overflow-hidden bg-neutral-200 text-danger [&_img]:size-full [&_img]:object-cover";
const PANE = "flex flex-col gap-2 overflow-y-auto rounded-md border border-divider bg-surface p-2";

/** The selected layer: the Mockup, or an overlay by its paint-order index. */
type Layer = "mockup" | number;

/**
 * One gallery image's edit dialog: its layers, the server's
 * render of the draft, and the selected layer's properties. Nothing reaches the listing until
 * Save, which hands back the edited entry; template and colour can't change here.
 */
export function EditImageDialog({
  index,
  entry,
  sources,
  picture,
  onSave,
  onClose,
}: {
  index: number;
  entry: TemplateMediaEntry;
  /** Where a Polaroid's image can come from; `sources.samples` is the Mockup's sample list. */
  sources: ImageSources;
  /** The entry's picture at full size: the server's render of whatever the draft holds. */
  picture: (entry: TemplateMediaEntry) => string;
  onSave: (entry: TemplateMediaEntry) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(entry);
  const [selected, setSelected] = useState<Layer>("mockup");
  const [picking, setPicking] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const closeAdding = useCallback(() => setAdding(false), []);
  const overlays = draft.overlays ?? [];
  // The server can't draw a Polaroid with no image or a removed one, so the preview leaves it out.
  const drawable = overlays.filter(
    (o) => !overlayPicture(o.image, sources).broken && hasImage(o.image),
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(entry);
  // No overlays is no `overlays` key, as the server writes the YAML, so Save compares alike.
  const setOverlays = (next: Overlay[]) => {
    const edited: TemplateMediaEntry = { ...draft, overlays: next };
    if (next.length === 0) delete edited.overlays;
    setDraft(edited);
  };
  const setOverlay = (at: number, o: Overlay) =>
    setOverlays(overlays.map((x, j) => (j === at ? o : x)));
  const move = (from: number, to: number) => {
    const next = [...overlays];
    const [o] = next.splice(from, 1);
    if (o) next.splice(to, 0, o);
    setOverlays(next);
    setSelected(to);
  };
  const add = () => {
    setOverlays([
      ...overlays,
      {
        type: "polaroid",
        image: startingImage(draft, sources),
        corner: "bottom-right",
        caption: "",
      },
    ]);
    setSelected(overlays.length);
  };
  const current = typeof selected === "number" ? overlays[selected] : undefined;
  return (
    // The dialog takes Escape before anything inside it, so it closes an open + Add menu first.
    <Dialog title="Edit image" onClose={adding ? closeAdding : onClose} className="edit-image">
      <span
        className="inline-flex items-center gap-[6px] text-sm text-ink-soft [&_svg]:size-[13px] [&_svg]:flex-none"
        title="Set where the image was added: the template list"
      >
        <LockSimpleIcon aria-hidden="true" />
        Image {index + 1} · {mediaLabel(entry)}
      </span>
      <div className="grid min-h-0 flex-1 grid-cols-[260px_minmax(0,1fr)_360px] grid-rows-[minmax(0,1fr)] gap-3 phone:grid-cols-[minmax(0,1fr)] phone:grid-rows-none phone:overflow-y-auto">
        <div className={PANE} role="listbox" aria-label="Layers">
          <div className="flex items-center px-[2px] pb-[4px]">
            <span className="eyebrow">Layers</span>
            <AddLayer
              open={adding}
              onToggle={() => setAdding(!adding)}
              onClose={closeAdding}
              onAdd={add}
            />
          </div>
          {/* Topmost first, as in a design tool: the last overlay paints on top. */}
          {overlays
            .map((o, at) => ({ o, at }))
            .reverse()
            .map(({ o, at }) => {
              const shown = overlayPicture(o.image, sources);
              return (
                <LayerRow
                  key={at}
                  on={selected === at}
                  thumb={shown.url}
                  broken={shown.broken}
                  title="Polaroid"
                  detail={
                    shown.broken
                      ? `Image removed · ${cornerLabel(o.corner).toLowerCase()}`
                      : cornerLabel(o.corner)
                  }
                  onSelect={() => setSelected(at)}
                >
                  <button
                    type="button"
                    className={MOVE}
                    aria-label="Move up"
                    disabled={at === overlays.length - 1}
                    onClick={() => move(at, at + 1)}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={MOVE}
                    aria-label="Move down"
                    disabled={at === 0}
                    onClick={() => move(at, at - 1)}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                  </button>
                </LayerRow>
              );
            })}
          <LayerRow
            on={selected === "mockup"}
            base
            thumb={pictureFor(draft, null, "tile")}
            title="Mockup"
            detail={draft.sample ? `prints ${draft.sample.id} · proof ${draft.sample.proof}` : ""}
            onSelect={() => setSelected("mockup")}
          >
            <LockSimpleIcon className="mx-2 text-ink-faint" aria-label="Always at the bottom" />
          </LayerRow>
          {overlays.length > 1 && (
            <span className="hint">Painted top to bottom: the last one sits on top.</span>
          )}
        </div>

        <div className="flex min-h-0 items-center justify-center rounded-md bg-neutral-100 p-2 [&_img]:max-h-full [&_img]:max-w-full [&_img]:rounded-sm [&_img]:object-contain">
          {/* No `key`: the browser keeps the last picture until the next one has loaded. */}
          <img
            src={picture({ ...draft, overlays: drawable })}
            alt={`Preview of image ${index + 1}`}
          />
        </div>

        <div className={PANE} aria-label="Properties">
          {typeof selected === "number" && current ? (
            <>
              <div className="flex items-center">
                <strong>Polaroid</strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm ml-auto"
                  onClick={() => {
                    setOverlays(overlays.filter((_, j) => j !== selected));
                    setSelected("mockup");
                  }}
                >
                  <TrashIcon aria-hidden="true" /> Remove
                </button>
              </div>
              <PolaroidForm
                overlay={current}
                sources={sources}
                sharesCorner={overlays.some(
                  (o, j) => j !== selected && o.corner === current.corner,
                )}
                onChange={(o) => setOverlay(selected, o)}
                onPickImage={() => setPicking(selected)}
              />
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <span className="eyebrow">Template and colour</span>
                <span className="text-sm text-ink-soft">{mediaLabel(draft)}</span>
              </div>
              {sources.samples && (
                <SampleChoices
                  samples={sources.samples}
                  listing={sources.listing}
                  draft={draft}
                  onChoose={(sample) => setDraft({ ...draft, sample })}
                />
              )}
            </>
          )}
        </div>
      </div>
      <Actions
        label="Save"
        disabled={!dirty || overlays.some((o) => !hasImage(o.image))}
        onCancel={onClose}
        onDo={() => onSave(draft)}
      />
      {picking !== null && overlays[picking] && (
        <ImagePicker
          sources={sources}
          current={overlays[picking].image}
          onPick={(image) => {
            const o = overlays[picking];
            if (o) setOverlay(picking, { ...o, image, fit: defaultFit(image) });
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </Dialog>
  );
}

/** A new Polaroid's image: the photo of the mockup's sample, if it has one; else none yet. */
function startingImage(draft: TemplateMediaEntry, sources: ImageSources): OverlayImage {
  const sample = sources.samples?.find((s) => s.id === draft.sample?.id);
  return sample && sources.photo(sample) ? { sample_photo: sample.id } : {};
}

function LayerRow({
  on,
  base = false,
  thumb,
  broken = false,
  title,
  detail,
  onSelect,
  children,
}: {
  on: boolean;
  base?: boolean;
  thumb: string | null;
  broken?: boolean;
  title: string;
  detail: string;
  onSelect: () => void;
  children: ReactNode;
}) {
  const classes = [
    "flex items-center gap-[2px] rounded-sm border",
    on ? "border-accent bg-accent-100" : "border-transparent",
    base && "mt-auto",
  ];
  return (
    <div role="option" aria-selected={on} className={classes.filter(Boolean).join(" ")}>
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-[6px] text-left text-inherit font-[inherit] text-[length:inherit] leading-[inherit]"
        onClick={onSelect}
      >
        <Thumb url={thumb} broken={broken} />
        <span className="min-w-0 text-left">
          <strong className="block text-sm">{title}</strong>
          <span className="block text-2xs text-ink-soft truncate">{detail}</span>
        </span>
      </button>
      {children}
    </div>
  );
}

/** A layer's picture; a gone image shows the broken-image mark, no image yet shows nothing. */
function Thumb({ url, broken }: { url: string | null; broken: boolean }) {
  return (
    <span className={THUMB}>
      {url && <img src={url} alt="" />}
      {broken && <ImageBrokenIcon aria-hidden="true" />}
    </span>
  );
}

/** **+ Add**: the overlays a layer can be. One so far. */
function AddLayer({
  open,
  onToggle,
  onClose,
  onAdd,
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onAdd: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useMenuDismiss(open, root, onClose);
  return (
    <div ref={root} className="relative ml-auto">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-expanded={open}
        onClick={onToggle}
      >
        <PlusIcon weight="bold" aria-hidden="true" /> Add
      </button>
      {open && (
        <Menu className="absolute right-0 top-[calc(100%+4px)] z-20 w-[260px]">
          <MenuItem
            onClick={() => {
              onAdd();
              onClose();
            }}
          >
            <CameraIcon size={18} aria-hidden="true" className="mt-[2px] flex-none" />
            <span>
              <strong className="block">Polaroid</strong>
              <span className="block text-2xs text-ink-soft whitespace-normal">
                One image on a tilted white card
              </span>
            </span>
          </MenuItem>
        </Menu>
      )}
    </div>
  );
}

/** One Polaroid's settings, as inspector rows: a label on the left, its control on the right. */
function PolaroidForm({
  overlay,
  sources,
  sharesCorner,
  onChange,
  onPickImage,
}: {
  overlay: Overlay;
  sources: ImageSources;
  /** Another overlay on this image already sits in the chosen corner. */
  sharesCorner: boolean;
  onChange: (next: Overlay) => void;
  onPickImage: () => void;
}) {
  const shown = overlayPicture(overlay.image, sources);
  const choose = !hasImage(overlay.image) || shown.broken;
  const fit = fitOf(overlay);
  return (
    <div className="flex flex-col">
      <Row label="Image">
        <div
          className={`flex min-w-0 items-center gap-2 rounded-sm border p-1 ${shown.broken ? "border-danger text-danger" : "border-divider"}`}
        >
          <Thumb url={shown.url} broken={shown.broken} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold" title={shown.label}>
              {shown.label}
            </span>
            {shown.broken && <span className="block text-2xs">Removed: choose another image</span>}
          </span>
          <button
            type="button"
            className={choose ? "btn btn-primary btn-sm" : "btn btn-ghost btn-sm"}
            onClick={onPickImage}
          >
            {choose ? "Choose…" : "Change…"}
          </button>
        </div>
      </Row>
      <Row label="Caption" htmlFor="polaroid-caption">
        <input
          id="polaroid-caption"
          className="input"
          value={overlay.caption}
          placeholder="No caption"
          maxLength={24}
          title="Handwritten under the photo. About 20 characters fit."
          onChange={(e) => onChange({ ...overlay, caption: e.target.value })}
        />
      </Row>
      <Row label="Corner">
        <div className="flex items-center gap-3">
          <CornerPad
            value={overlay.corner}
            onChange={(corner) => onChange({ ...overlay, corner })}
          />
          <span className="text-sm font-semibold">{cornerLabel(overlay.corner)}</span>
        </div>
      </Row>
      {sharesCorner && (
        <span className="hint pb-2 pl-[84px]">
          Another overlay is already in this corner; they&apos;ll overlap.
        </span>
      )}
      <Row label="Fit">
        <Segmented<Fit>
          label="Fit"
          className="w-fit"
          value={fit}
          onChange={(next) => onChange({ ...overlay, fit: next })}
          options={[
            { value: "fill", label: "Fill", title: "Crops the image to the square window" },
            { value: "whole", label: "Whole", title: "Shows all of it, on the card colour" },
          ]}
        />
      </Row>
    </div>
  );
}

/** One inspector row: `label` on the left, ruled off from the next row. */
function Row({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3 border-b border-divider py-3 last:border-b-0">
      <label htmlFor={htmlFor} className="text-sm text-ink-soft">
        {label}
      </label>
      {children}
    </div>
  );
}

/** The corner as a 2×2 pad: a dot in each corner, the chosen one large and filled. */
function CornerPad({ value, onChange }: { value: Corner; onChange: (corner: Corner) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Corner"
      className="grid size-[64px] grid-cols-2 grid-rows-2 rounded-[6px] border border-divider bg-bg"
    >
      {CORNERS.map((c) => {
        const on = c.value === value;
        return (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={c.label}
            title={c.label}
            onClick={() => onChange(c.value)}
            className={`group flex cursor-pointer border-0 bg-transparent p-[6px] ${c.value.startsWith("top") ? "items-start" : "items-end"} ${c.value.endsWith("left") ? "justify-start" : "justify-end"}`}
          >
            <span
              className={`block rounded-full transition-all ${on ? "size-[12px] bg-accent" : "size-[6px] bg-neutral-400 group-hover:size-[9px] group-hover:bg-neutral-500"}`}
            />
          </button>
        );
      })}
    </div>
  );
}

/** The Mockup layer's **Sample**: every proof, grouped by sample, as a radio group. */
function SampleChoices({
  samples,
  listing,
  draft,
  onChoose,
}: {
  samples: readonly Sample[];
  listing: string;
  draft: TemplateMediaEntry;
  onChoose: (sample: SampleChoice) => void;
}) {
  const unmade = samples.filter((s) => s.proofs.length === 0).map((s) => s.label);
  return (
    <div className="flex flex-col gap-1" role="radiogroup" aria-label="Sample">
      <span className="eyebrow">Sample</span>
      {samples.map((sample) =>
        sample.proofs.length === 0 ? null : (
          <div key={sample.id} className="flex flex-col gap-1 mt-1">
            <span className="text-xs font-semibold">{sample.label}</span>
            <div className="flex flex-wrap gap-2">
              {sample.proofs.map((proof, k) => {
                const on = draft.sample?.id === sample.id && draft.sample.proof === proof.id;
                return (
                  <button
                    key={proof.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={`${sample.label} · Proof ${k + 1}`}
                    className={choiceClass(on)}
                    onClick={() => onChoose({ id: sample.id, proof: proof.id })}
                  >
                    <img
                      src={sampleFileUrl(
                        listing,
                        sample.id,
                        proofFile(proof),
                        proof.made_at,
                        "thumbnail",
                      )}
                      alt=""
                    />
                    <span>Proof {k + 1}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ),
      )}
      {unmade.length > 0 && <span className="hint">{noProofsYet(unmade)}</span>}
    </div>
  );
}
