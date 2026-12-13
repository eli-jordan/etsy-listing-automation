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
import type { ReactNode } from "react";
import type { EditorState, LayerEditor } from "./store";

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

/** The bottom dock (the prototype's, in `App.jsx`): the tools, and above them undo, redo,
 * duplicate and delete. Select is the one tool until the add tools arrive with the side panel
 * (PR 5b). */
export function Dock({ editor, state }: { editor: LayerEditor; state: EditorState }) {
  const none = state.selection.length === 0;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 flex flex-col items-center gap-2 [&>*]:pointer-events-auto">
      <div className={BAR} role="toolbar" aria-label="Edit">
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
      <div className={BAR} role="toolbar" aria-label="Tools">
        {TOOLS.map((tool, i) => (
          <button
            key={tool.key}
            type="button"
            className={[
              "grid size-10 place-items-center rounded-md text-lg",
              i === 0 ? "bg-accent text-bg" : "text-ink-soft disabled:opacity-40",
            ].join(" ")}
            aria-label={`${tool.label} (${tool.key})`}
            aria-pressed={i === 0}
            title={`${tool.label} (${tool.key})`}
            disabled={i !== 0}
          >
            {tool.icon}
          </button>
        ))}
      </div>
    </div>
  );
}
