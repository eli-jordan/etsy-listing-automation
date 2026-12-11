import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { useCallback, useRef, useState } from "react";
import { type Sample, sampleFileUrl } from "../../api/samples";
import { Dialog } from "../../components/ui/Dialog";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { mediaLabel, pictureFor } from "../../media";
import type { TemplateMediaEntry } from "../../types";
import { THUMB } from "./ChipMenu";
import { proofFile } from "./perOrder";

const PANE = "flex flex-col gap-2 overflow-y-auto rounded-md border border-divider bg-surface p-2";
const PROOF =
  "flex w-[84px] cursor-pointer flex-col items-center gap-[2px] rounded-sm border-2 p-[3px] font-body text-2xs text-text [&_img]:size-[74px] [&_img]:rounded-[3px] [&_img]:object-cover";

/**
 * One gallery image's edit dialog (interactions, *The edit dialog*): its layers, the server's
 * render of the draft, and the selected layer's properties. Nothing reaches the listing until
 * Save, which hands back the edited entry; template and colour can't change here.
 */
export function EditImageDialog({
  index,
  entry,
  samples,
  listing,
  picture,
  onSave,
  onClose,
}: {
  index: number;
  entry: TemplateMediaEntry;
  /** A custom listing's samples; `undefined` on a stock listing, which has none. */
  samples: readonly Sample[] | null | undefined;
  listing: string;
  /** The entry's picture at full size: the server's render of whatever the draft holds. */
  picture: (entry: TemplateMediaEntry) => string;
  onSave: (entry: TemplateMediaEntry) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(entry);
  const [adding, setAdding] = useState(false);
  const closeAdding = useCallback(() => setAdding(false), []);
  const dirty = JSON.stringify(draft) !== JSON.stringify(entry);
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
            <AddLayer open={adding} onToggle={() => setAdding(!adding)} onClose={closeAdding} />
          </div>
          <div
            role="option"
            aria-selected="true"
            className="mt-auto flex items-center gap-2 rounded-sm border border-accent bg-accent-100 p-[6px]"
          >
            <img className={THUMB} src={pictureFor(draft, null, "tile")} alt="" />
            <span className="min-w-0 flex-1">
              <strong className="block text-sm">Mockup</strong>
              {draft.sample && (
                <span className="block text-2xs text-ink-soft truncate">
                  prints {draft.sample.id} · proof {draft.sample.proof}
                </span>
              )}
            </span>
            <LockSimpleIcon className="text-ink-faint" aria-label="Always at the bottom" />
          </div>
        </div>

        <div className="flex min-h-0 items-center justify-center rounded-md bg-neutral-100 p-2 [&_img]:max-h-full [&_img]:max-w-full [&_img]:rounded-sm [&_img]:object-contain">
          {/* No `key`: the browser keeps the last picture until the next one has loaded. */}
          <img src={picture(draft)} alt={`Preview of image ${index + 1}`} />
        </div>

        <div className={PANE} aria-label="Properties">
          <div className="flex flex-col gap-1">
            <span className="eyebrow">Template and colour</span>
            <span className="text-sm text-ink-soft">{mediaLabel(draft)}</span>
          </div>
          {samples && (
            <SampleChoices
              samples={samples}
              listing={listing}
              draft={draft}
              onChoose={(sample) => setDraft({ ...draft, sample })}
            />
          )}
        </div>
      </div>
      <div className="confirm-dialog__actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!dirty}
          onClick={() => onSave(draft)}
        >
          Save
        </button>
      </div>
    </Dialog>
  );
}

/** **+ Add**: the overlays a layer can be. The Polaroid arrives with its form in PR 5 of the
 * gallery-overlays plan, so it is shown, disabled. */
function AddLayer({
  open,
  onToggle,
  onClose,
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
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
          <MenuItem onClick={onClose} disabled>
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
  onChoose: (sample: { id: string; proof: string }) => void;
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
                    className={`${PROOF} ${on ? "border-accent bg-accent-100 font-bold" : "border-transparent bg-bg hover:bg-neutral-100"}`}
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

/** "Tank, Maple and Ziggy have no proofs yet." */
function noProofsYet(labels: string[]): string {
  const last = labels.at(-1);
  const names = labels.length === 1 ? last : `${labels.slice(0, -1).join(", ")} and ${last}`;
  return `${names} ${labels.length === 1 ? "has" : "have"} no proofs yet.`;
}
