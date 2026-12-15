import type { catalogue } from "../../core/refs";
import { useEffect, useRef } from "react";
import { KindIcon } from "./KindIcon";

export type ReferenceChoice = ReturnType<typeof catalogue>[number];

export function ReferenceList({
  items,
  active,
  onPick,
  id,
}: {
  items: ReferenceChoice[];
  active: number;
  onPick: (path: string) => void;
  id: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  return (
    <div ref={root} role="listbox" id={id} aria-label="References" className="editor-ref-list">
      {items.map((item, index) => (
        <button
          key={item.path}
          id={`${id}-${index}`}
          type="button"
          role="option"
          aria-selected={active === index}
          className="editor-ref-option"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(item.path)}
        >
          <KindIcon kind={item.type} />
          <span>
            <b>{item.label}</b>
            <code>{item.path}</code>
          </span>
          <small>{item.type === "image" ? "Image" : String(item.value ?? "No value")}</small>
        </button>
      ))}
      {!items.length && <p className="hint p-2">No matching references.</p>}
    </div>
  );
}
