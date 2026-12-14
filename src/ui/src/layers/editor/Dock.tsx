import { ArrowArcLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowArcLeft";
import { ArrowArcRightIcon } from "@phosphor-icons/react/dist/csr/ArrowArcRight";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { CursorIcon } from "@phosphor-icons/react/dist/csr/Cursor";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { ShapesIcon } from "@phosphor-icons/react/dist/csr/Shapes";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type ReactNode, useEffect, useRef } from "react";
import type { EditorState, LayerEditor, Tool } from "./store";
import { CircleIcon } from "@phosphor-icons/react/dist/csr/Circle";
import { RectangleIcon } from "@phosphor-icons/react/dist/csr/Rectangle";
import { LineSegmentIcon } from "@phosphor-icons/react/dist/csr/LineSegment";
import { TriangleIcon } from "@phosphor-icons/react/dist/csr/Triangle";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { SHAPES } from "../core/model";
import { Menu } from "../../components/ui/Menu";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useModal } from "../../hooks/useModal";

const TOOL_IDS: Tool[] = ["select", "text", "image", "sticker", "shape", "component"];
const TOOLS: { key: string; label: string; icon: ReactNode }[] = [
  { key: "V", label: "Select", icon: <CursorIcon weight="fill" aria-hidden="true" /> },
  { key: "T", label: "Text", icon: <TextTIcon aria-hidden="true" /> },
  { key: "I", label: "Image", icon: <ImageIcon aria-hidden="true" /> },
  { key: "S", label: "Sticker", icon: <SmileyIcon aria-hidden="true" /> },
  { key: "R", label: "Shape", icon: <ShapesIcon aria-hidden="true" /> },
  { key: "L", label: "Add component", icon: <StackIcon aria-hidden="true" /> },
];

const BAR = "flex items-center gap-1 rounded-lg bg-surface p-1 [box-shadow:var(--shadow-md)]";

function Action({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="btn-icon"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function Dock({
  editor,
  state,
  onText,
}: {
  editor: LayerEditor;
  state: EditorState;
  onText: () => void;
}) {
  const none = state.selection.length === 0;
  const root = useRef<HTMLDivElement>(null);
  useMenuDismiss(state.shapeMenu, root, editor.closeShapes);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 flex flex-col items-center gap-2 [&>*]:pointer-events-auto">
      <div className={BAR + (state.shapeMenu ? " invisible" : "")} role="toolbar" aria-label="Edit">
        <Action label="Undo (Ctrl Z)" disabled={!state.canUndo} onClick={editor.undo}>
          <ArrowArcLeftIcon aria-hidden="true" />
        </Action>
        <Action label="Redo (Ctrl Shift Z)" disabled={!state.canRedo} onClick={editor.redo}>
          <ArrowArcRightIcon aria-hidden="true" />
        </Action>
        <Action label="Duplicate (Ctrl D)" disabled={none} onClick={editor.duplicate}>
          <CopyIcon aria-hidden="true" />
        </Action>
        <Action label="Delete (Delete)" disabled={none} onClick={editor.remove}>
          <TrashIcon aria-hidden="true" />
        </Action>
      </div>
      <div ref={root} className={`relative ${BAR}`} role="toolbar" aria-label="Tools">
        {state.shapeMenu && <ShapeFlyout editor={editor} shape={state.shape} />}
        {TOOLS.map((tool, i) => (
          <button
            key={tool.key}
            type="button"
            className={[
              "grid size-10 place-items-center rounded-md text-lg",
              TOOL_IDS[i] === state.tool
                ? "bg-accent text-bg"
                : "text-ink-soft hover:bg-neutral-100",
            ].join(" ")}
            aria-label={`${tool.label} (${tool.key})`}
            aria-pressed={TOOL_IDS[i] === state.tool}
            aria-expanded={tool.key === "R" ? state.shapeMenu : undefined}
            title={`${tool.label} (${tool.key})`}
            onClick={() => {
              if (tool.key === "T") return onText();
              if (tool.key === "R" && state.shapeMenu) return editor.closeShapes();
              editor.setTool(TOOL_IDS[i] ?? "select");
            }}
          >
            {tool.icon}
          </button>
        ))}
      </div>
    </div>
  );
}

const SHAPE_ICONS = [RectangleIcon, CircleIcon, LineSegmentIcon, TriangleIcon, StarIcon];

function ShapeFlyout({ editor, shape }: { editor: LayerEditor; shape: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, editor.closeShapes);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);
  return (
    <Menu
      menuRef={ref}
      className="absolute right-0 bottom-[calc(100%+8px)] left-0 flex justify-center gap-1 p-2"
    >
      {SHAPES.map((item, index) => {
        const Icon = SHAPE_ICONS[index] ?? RectangleIcon;
        return (
          <button
            type="button"
            role="menuitemradio"
            aria-checked={shape === item.value}
            aria-label={item.label}
            key={item.value}
            title={item.label}
            className="btn-icon aria-checked:bg-accent-100"
            onClick={() => editor.setShape(item.value)}
          >
            <Icon aria-hidden="true" />
          </button>
        );
      })}
    </Menu>
  );
}
