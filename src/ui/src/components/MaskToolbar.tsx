import { EraserIcon } from "@phosphor-icons/react/dist/csr/Eraser";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
export interface MaskControls {
  editing: boolean;
  setEditing: (value: boolean) => void;
  mode: "mask" | "unmask";
  setMode: (value: "mask" | "unmask") => void;
  diameter: number;
  setDiameter: (value: number) => void;
  canEdit: boolean;
  canUndo: boolean;
  undo: () => void;
  reset: () => void;
}
/** The brushes' floating toolbar under the photo. Its buttons' looks are in marigold.css: they
 * are classless, so the app's `button:not([class])` hover still reaches them. */
const DOCK =
  "mg-mask-dock relative z-8 mx-auto my-[8px] flex w-fit max-w-[calc(100%-12px)] flex-wrap items-center justify-center gap-[4px] rounded-[10px] border border-divider bg-bg p-[7px] [font:12px_var(--font-body)] [box-shadow:0_4px_16px_#30282020] max-[600px]:gap-[2px] max-[600px]:p-[5px] phone:gap-2";

const DIVIDER = "mx-[2px] my-0 h-[22px] w-px shrink-0 bg-divider phone:hidden";

export function MaskBrushDock({ controls: c }: { controls: MaskControls }) {
  if (!c.editing) {
    return (
      <div className={DOCK}>
        <button
          type="button"
          className="mg-mask-edit"
          disabled={!c.canEdit}
          title={!c.canEdit ? "Prepare the template to create an editable mask" : undefined}
          onClick={() => c.setEditing(true)}
        >
          Edit mask
        </button>
      </div>
    );
  }
  return (
    <div
      className={DOCK}
      role="toolbar"
      aria-label="Mask brushes"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          c.setEditing(false);
        }
      }}
    >
      <span className="mg-mask-legend inline-flex basis-full items-center justify-center gap-[6px] text-2xs text-neutral-700 [&_i]:size-[9px] [&_i]:rounded-[2px] [&_i]:border [&_i]:border-[#df5050] [&_i]:bg-[rgba(237,55,55,0.38)]">
        <i />
        Red = hidden print
      </span>
      <button type="button" aria-pressed={c.mode === "mask"} onClick={() => c.setMode("mask")}>
        <PaintBrushIcon />
        Mask
      </button>
      <button type="button" aria-pressed={c.mode === "unmask"} onClick={() => c.setMode("unmask")}>
        <EraserIcon />
        Unmask
      </button>
      <span className={DIVIDER} />
      <label className="flex items-center gap-[6px] text-2xs whitespace-nowrap max-[600px]:[&_input]:w-[40px] phone:flex-[1_1_100%] phone:gap-2 phone:[&_input]:h-[36px] phone:[&_input]:flex-1 [&_input]:w-[55px] [&_input]:accent-accent">
        {" "}
        <input
          aria-label="Brush size"
          type="range"
          min={8}
          max={80}
          value={c.diameter}
          onChange={(e) => c.setDiameter(Number(e.target.value))}
        />
        <span>{c.diameter}px</span>
      </label>
      <span className={DIVIDER} />
      <button type="button" aria-label="Undo brush stroke" disabled={!c.canUndo} onClick={c.undo}>
        Undo
      </button>
      <button type="button" aria-label="Reset mask" disabled={!c.canEdit} onClick={c.reset}>
        Reset
      </button>
      <button type="button" className="mg-mask-done" onClick={() => c.setEditing(false)}>
        Done
      </button>
    </div>
  );
}
