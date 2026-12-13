import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { isRef } from "../../core/refs";
import type { Layer } from "../../core/types";
import type { LayerEditor } from "../store";
import { PanelHead, Section } from "./controls";

export function Arrange({ editor }: { editor: LayerEditor }) {
  const actions = [
    ["Bring forward", () => editor.reorder("forward"), ArrowUpIcon],
    ["Send backward", () => editor.reorder("backward"), ArrowDownIcon],
    ["Duplicate selection", editor.duplicate, CopyIcon],
    ["Delete selection", editor.remove, TrashIcon],
  ] as const;
  return (
    <Section title="Arrange">
      <div className="flex items-center justify-between gap-2">
        {actions.map(([label, action, Icon]) => (
          <button
            key={label}
            type="button"
            className="btn-icon"
            aria-label={label}
            title={label}
            onClick={action}
          >
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>
    </Section>
  );
}

export function MultiPanel({ editor, selected }: { editor: LayerEditor; selected: Layer[] }) {
  const groupId = selected[0]?.groupId;
  const grouped = groupId !== undefined && selected.every((layer) => layer.groupId === groupId);
  const align = (axis: "x" | "y") => {
    const positions = selected.map((layer) => Number(layer[axis] ?? 0));
    const centre = (Math.min(...positions) + Math.max(...positions)) / 2;
    editor.change(Object.fromEntries(selected.map((layer) => [layer.id, { [axis]: centre }])));
  };
  return (
    <>
      <PanelHead
        title={grouped ? "Group" : `${selected.length} selected`}
        onClose={() => editor.select([])}
      />
      <Section title="Group">
        <button
          type="button"
          className="btn btn-secondary"
          aria-label={grouped ? "Ungroup selection" : "Group selection"}
          onClick={grouped ? editor.ungroup : editor.group}
        >
          {grouped ? "Ungroup" : "Group"}
        </button>
      </Section>
      <Section title="Align">
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={selected.some((layer) => isRef(layer.x))}
            onClick={() => align("x")}
          >
            Align horizontal centres
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={selected.some((layer) => isRef(layer.y))}
            onClick={() => align("y")}
          >
            Align vertical centres
          </button>
        </div>
      </Section>
    </>
  );
}
