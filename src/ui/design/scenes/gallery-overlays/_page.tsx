// The listing editor on its Listing Images tab: the real head, issues banner and tabs, then
// the tab's two columns (the left column is the direction's to fill) over the preview and
// the gallery reel. Tiles use the reel's own classes; the overlay badge and tile foot are new.
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import { EditableName } from "../../../src/components/EditableName";
import { Tabs } from "../../../src/components/ui/Tabs";
import { EditorHead } from "../../../src/pages/ListingEditorPage";
import { IssuesBanner } from "../../../src/pages/editor/IssuesBanner";
import { SaveMeta } from "../../../src/pages/editor/saveMeta";
import type { Issue, ListingDetail } from "../../../src/types";
import { COLOURS, TEMPLATES, entryLabel, type Entry } from "./_data";
import { Picture } from "./_overlays";

const SAVED_AT = Date.now() - 60 * 1000;

const TABS = [
  { id: "variants", label: "Variants" },
  { id: "pricing", label: "Pricing" },
  { id: "images", label: "Listing Images" },
  { id: "details", label: "Listing Details" },
  { id: "customisation", label: "Customisation" },
  { id: "messages", label: "Buyer messages" },
];

/** The left column as it is today: the template and file locator, condensed. */
export function Locator({
  on = ["mustard"],
  onToggle,
  counts = {},
  chipGoto,
  menuFor = null,
  menu,
}: {
  on?: string[];
  onToggle?: (colour: string) => void;
  /** Images per colour on the first template; a selected chip with more than one shows the count. */
  counts?: Record<string, number>;
  /** Where a selected chip walks in play mode: its menu frame. */
  chipGoto?: (colour: string) => string | undefined;
  menuFor?: string | null;
  menu?: ReactNode;
}) {
  const names = Object.keys(TEMPLATES);
  return (
    <div className="locator">
      <div className="locator__head">
        <span className="locator__title font-heading text-lg">Add media</span>
      </div>
      <div className="seg locator__modes" role="tablist" aria-label="Add">
        <span className="seg-opt seg-opt--on">Templates</span>
        <span className="seg-opt">Images</span>
      </div>
      <label className="locator__search">
        <MagnifyingGlassIcon className="locator__glass" weight="bold" aria-hidden="true" />
        <input className="input" placeholder="Search templates" aria-label="Search templates" />
      </label>
      <div className="locator__list">
        {names.map((n, i) => (
          <div key={n} className={i === 0 ? "loc-tmpl loc-tmpl--open" : "loc-tmpl"}>
            <div className="loc-tmpl__head">
              <span className="size-[30px] flex-none rounded-sm bg-neutral-200 overflow-hidden [&_img]:w-full [&_img]:h-full [&_img]:object-cover">
                <img src={TEMPLATES[n].photo} alt="" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="loc-tmpl__name">{n}</span>
              </span>
            </div>
            {i === 0 && (
              <div className="loc-tmpl__body">
                <div className="chips">
                  {COLOURS.map((c) => (
                    <span key={c} className="go-chipwrap">
                      <button
                        type="button"
                        className={on.includes(c) ? "chip chip--on" : "chip"}
                        aria-pressed={on.includes(c)}
                        aria-haspopup={on.includes(c) ? "menu" : undefined}
                        aria-expanded={on.includes(c) ? menuFor === c : undefined}
                        data-goto={on.includes(c) ? chipGoto?.(c) : undefined}
                        onClick={() => onToggle?.(c)}
                      >
                        {(counts[c] ?? 0) > 1 ? `${c} ·${counts[c]}` : c}
                      </button>
                      {menuFor === c && menu}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A mockup tile's one control: it opens the edit dialog. */
export function EditButton({ goto, onClick }: { goto?: string; onClick?: () => void }) {
  return (
    <button type="button" className="btn btn-secondary go-tile__btn" data-goto={goto} onClick={onClick}>
      <PencilSimpleIcon aria-hidden="true" /> Edit
    </button>
  );
}

/** Every frame's tiles: mockups get Edit, which walks to the edit dialog. */
export const editFoot = (goto = "gallery-overlays/edit", onClick?: (i: number) => void) =>
  (e: Entry, i: number) => (e.kind === "mockup" ? <EditButton goto={goto} onClick={onClick && (() => onClick(i))} /> : null);

export function EditorScreen({
  name = "custom-metal-guitar-pet",
  custom = true,
  media,
  preview,
  selected,
  onSelect,
  left,
  issues = [],
  tileFoot,
  blocked = [],
  reelAction,
  reelNote,
  previewFoot,
  overlay,
  locatorOn,
  onToggleColour,
  locator,
}: {
  /** Extra locator props: chip counts, the chip menu. */
  locator?: Omit<Parameters<typeof Locator>[0], "on" | "onToggle">;
  reelNote?: ReactNode;
  locatorOn?: string[];
  onToggleColour?: (colour: string) => void;
  name?: string;
  custom?: boolean;
  media: Entry[];
  /** The picture on the large stage: the selected entry, live while it is edited. */
  preview: Entry | null;
  selected: number | null;
  onSelect?: (i: number) => void;
  left?: ReactNode;
  issues?: Issue[];
  tileFoot?: (entry: Entry, i: number) => ReactNode;
  blocked?: number[];
  reelAction?: ReactNode;
  previewFoot?: ReactNode;
  overlay?: ReactNode;
}) {
  const detail = {
    name,
    kind: custom ? "custom" : "stock",
    status: "live",
    etsy_listing_id: 1840023377,
    printify_product_id: null,
    issues,
  } as unknown as ListingDetail;
  const images = media.length;
  const foot = tileFoot ?? editFoot();
  return (
    <div className="editor go-editor">
      <EditorHead
        detail={detail}
        onBack={() => {}}
        flush={async () => ({}) as never}
        title={<EditableName value={name} onCommit={() => {}} />}
        meta={<SaveMeta save={{ kind: "saved", savedAt: SAVED_AT }} name={name} />}
      />
      <IssuesBanner issues={issues} activeTab="images" onJumpTo={() => {}} />
      <Tabs
        label="Listing sections"
        className="tabs"
        value="images"
        onChange={() => {}}
        tabs={(custom ? TABS : TABS.slice(0, 4)).map((t) => ({
          id: t.id,
          label:
            t.id === "images" && issues.length > 0 ? (
              <>
                {t.label} <span className="tab-badge tab-badge--warn">{issues.length}</span>
              </>
            ) : (
              t.label
            ),
        }))}
      />
      <div className="images-tab go-images">
        {left ?? <Locator on={locatorOn} onToggle={onToggleColour} counts={foldedCounts(media)} {...locator} />}
        <div className="images-right">
          <div className="preview-pane">
            <div className="preview-stage preview-stage--large go-stage">
              {preview ? <Picture entry={preview} className="go-stage__pic" /> : <span className="text-ink-faint">Point at something on the left</span>}
            </div>
            <div className="preview-foot go-foot">
              <span className="min-w-0">
                <strong className="block text-sm">{preview ? entryLabel(preview) : ""}</strong>
                <span className="block text-2xs text-ink-faint">
                  {preview?.kind === "mockup"
                    ? `prints ${preview.sample.id} · proof ${preview.sample.proof}${preview.overlays.length ? ` · ${preview.overlays.length === 1 ? "1 overlay" : `${preview.overlays.length} overlays`}` : ""}`
                    : ""}
                </span>
              </span>
              <span className="flex gap-2 items-center ml-auto">{previewFoot}</span>
            </div>
          </div>
          <div className="reel">
            <div className="flex items-baseline gap-2 flex-wrap mb-2">
              <span className="eyebrow">Listing gallery</span>
              <span className="text-xs text-ink-soft">{images} of 20 images</span>
              <span className="text-xs text-ink-soft">0 of 1 videos</span>
              <span className="ml-auto text-2xs text-ink-faint">Drag a tile to change the order Etsy shows them in</span>
              {reelAction}
            </div>
            {reelNote}
            <div className="reel__track">
              {media.map((e, i) => {
                const isBlocked = blocked.includes(i);
                const count = e.kind === "mockup" ? e.overlays.length : 0;
                return (
                  <div key={i} className={["rtile", selected === i ? "rtile--selected" : "", isBlocked ? "go-tile--blocked" : ""].join(" ")}>
                    <div className="rtile__face" onClick={() => onSelect?.(i)}>
                      <Picture entry={e} className="go-tile__pic" />
                      <span className="rtile__pos">{i + 1}</span>
                      {count > 0 && (
                        <span className="go-tile__badge" title={count === 1 ? "1 overlay" : `${count} overlays`}>
                          <CameraIcon weight="bold" aria-hidden="true" />
                          {count > 1 && count}
                        </span>
                      )}
                      {isBlocked && (
                        <span className="go-tile__warn" title="This image can't be made">
                          <WarningIcon weight="fill" aria-hidden="true" />
                        </span>
                      )}
                      {i === 0 && <span className="rtile__first">Etsy thumbnail</span>}
                    </div>
                    <span className="block mt-[4px] text-2xs leading-[1.25] text-center text-ink-soft go-tile__label">{entryLabel(e)}</span>
                    {foot(e, i)}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {overlay}
    </div>
  );
}

/** Images per colour on the folded template, for the chip counts. */
function foldedCounts(media: Entry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of media) if (e.kind === "mockup" && e.template === "cc1717-folded-with-hat-and-leaf") counts[e.colour] = (counts[e.colour] ?? 0) + 1;
  return counts;
}
