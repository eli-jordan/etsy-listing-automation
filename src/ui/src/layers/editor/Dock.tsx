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
import { unlocked } from "../core/ops";
import { IconButton } from "../../components/ui/IconButton";
import { Menu } from "../../components/ui/Menu";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useModal } from "../../hooks/useModal";

const TOOLS: { id: Tool; key: string; label: string; icon: ReactNode }[] = [
  {
    id: "select",
    key: "V",
    label: "Select",
    icon: <CursorIcon weight="fill" aria-hidden="true" />,
  },
  { id: "text", key: "T", label: "Text", icon: <TextTIcon aria-hidden="true" /> },
  { id: "image", key: "I", label: "Image", icon: <ImageIcon aria-hidden="true" /> },
  { id: "sticker", key: "S", label: "Sticker", icon: <SmileyIcon aria-hidden="true" /> },
  { id: "shape", key: "R", label: "Shape", icon: <ShapesIcon aria-hidden="true" /> },
  { id: "component", key: "L", label: "Add component", icon: <StackIcon aria-hidden="true" /> },
];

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
  const actions = [
    ["Undo (Ctrl Z)", editor.undo, !state.canUndo, ArrowArcLeftIcon],
    ["Redo (Ctrl Shift Z)", editor.redo, !state.canRedo, ArrowArcRightIcon],
    ["Duplicate (Ctrl D)", editor.duplicate, none, CopyIcon],
    [
      "Delete (Delete)",
      editor.remove,
      unlocked(state.layers, state.selection).length === 0,
      TrashIcon,
    ],
  ] as const;
  const root = useRef<HTMLDivElement>(null);
  useMenuDismiss(state.shapeMenu, root, editor.closeShapes);
  return (
    <div className="editor-dock-stack">
      <div
        className={`editor-quick${state.shapeMenu ? " invisible" : ""}`}
        role="toolbar"
        aria-label="Edit"
      >
        {actions.map(([label, onClick, disabled, Icon]) => (
          <IconButton key={label} label={label} title={label} disabled={disabled} onClick={onClick}>
            <Icon aria-hidden="true" />
          </IconButton>
        ))}
      </div>
      <div ref={root} className="editor-dock" role="toolbar" aria-label="Tools">
        {state.shapeMenu && <ShapeFlyout editor={editor} shape={state.shape} />}
        {TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className="editor-tool"
            aria-label={`${tool.label} (${tool.key})`}
            aria-pressed={tool.id === state.tool}
            aria-expanded={tool.id === "shape" ? state.shapeMenu : undefined}
            title={`${tool.label} (${tool.key})`}
            disabled={state.component !== undefined && tool.id === "component"}
            onClick={() => {
              if (tool.id === "text") return onText();
              if (tool.id === "shape" && state.shapeMenu) return editor.closeShapes();
              editor.setTool(tool.id);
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
    <Menu menuRef={ref} className="editor-shape-flyout">
      {SHAPES.map((item, index) => {
        const Icon = SHAPE_ICONS[index] ?? RectangleIcon;
        return (
          <IconButton
            role="menuitemradio"
            aria-checked={shape === item.value}
            label={item.label}
            key={item.value}
            title={item.label}
            className="aria-checked:bg-accent-100"
            onClick={() => editor.setShape(item.value)}
          >
            <Icon aria-hidden="true" />
          </IconButton>
        );
      })}
    </Menu>
  );
}
