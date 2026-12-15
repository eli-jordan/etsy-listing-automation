import { ReferenceList } from "./ReferenceList";
import { referenceChoices } from "./referenceChoices";
import { use, useId, useLayoutEffect, useRef, useState } from "react";
import { envFor, evaluate, parse, refsIn } from "../../core/refs";
import type { BoundVariable, Value, Where } from "../../core/types";
import { Pictures } from "./pictures";
import { usePicker } from "./usePicker";
import { ReferenceIssues, ReferenceTip } from "./ReferenceValue";
import {
  caret,
  insertChip,
  plainText,
  readValue,
  removeChipBeforeCaret,
  renderValue,
  textAtCaret,
} from "./refDom";

export interface ReferenceScope {
  where?: Where;
  previewWhere?: Where;
  vars?: BoundVariable[];
}
type Completion = { query: string; range: Range; active: number };

export function RefInput({
  label,
  value,
  onChange,
  where = "free",
  previewWhere = where,
  vars = [],
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
} & ReferenceScope) {
  const { context } = use(Pictures);
  const env = envFor(context, { where: previewWhere, vars });
  const root = useRef<HTMLDivElement>(null);
  const last = useRef<Value>(undefined);
  const inserted = useRef<Text | null>(null);
  const { root: wrap, anchor, position, dismiss, toggle } = usePicker(340);
  const [completion, setCompletion] = useState<Completion | null>(null);
  const menu = position ? completion : null;
  const setMenu = (next: Completion | null) => {
    setCompletion(next);
    if (next === null) dismiss();
    else if (!position) toggle();
  };
  const [tip, setTip] = useState<{ path: string; rect: DOMRect } | null>(null);
  const list = useId();
  const items = referenceChoices(envFor(context, { where, vars }), "text", menu?.query ?? "");
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    if (last.current !== value || document.activeElement !== element)
      renderValue(element, value, env);
    for (const token of element.querySelectorAll<HTMLElement>("[data-ref]")) {
      const problems = evaluate(`{${token.dataset.ref}}`, "text", env).issues;
      const warning = problems.length ? "missing" : "ok";
      token.dataset.state = problems.some((issue) => issue.level === "error") ? "error" : warning;
    }
    last.current = value;
  });

  const emit = () => {
    if (!root.current) return;
    let next = readValue(root.current);
    while (next.endsWith("\n")) next = next.slice(0, -1);
    last.current = next;
    onChange(next);
  };
  const detect = () => {
    const at = root.current && textAtCaret(root.current);
    const match = at && /(?:^|[^{])\{([A-Za-z0-9_.\- ]{0,80})$/.exec(plainText(at.before));
    if (!at || !match) return setMenu(null);
    const query = match[1] ?? "";
    const range = document.createRange();
    range.setStart(at.node, at.end - query.length - 1);
    range.setEnd(at.node, at.end);
    setMenu({ query, range, active: 0 });
  };
  const pick = (path: string) => {
    if (!root.current) return;
    inserted.current = null;
    insertChip(root.current, path, env, menu?.range);
    setMenu(null);
    emit();
  };
  const close = () => {
    const node = inserted.current;
    inserted.current = null;
    if (node?.isConnected && node.data.startsWith("{")) {
      node.deleteData(0, 1);
      emit();
    }
    setMenu(null);
  };
  const input = () => {
    const at = root.current && textAtCaret(root.current);
    const parts = at && parse(plainText(at.before));
    const path = parts?.at(-1)?.ref;
    if (at && path && root.current) {
      inserted.current = null;
      const range = document.createRange();
      range.setStart(at.node, at.before.lastIndexOf("{"));
      range.setEnd(at.node, at.end);
      insertChip(root.current, path, env, range);
      setMenu(null);
    } else detect();
    emit();
  };
  const result = evaluate(value, "text", env);
  return (
    <span ref={wrap} className="block w-full min-w-0">
      <div className="editor-ref-input">
        <div
          ref={root}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label={label}
          aria-multiline="true"
          aria-autocomplete="list"
          aria-expanded={menu !== null}
          aria-controls={menu ? list : undefined}
          aria-activedescendant={menu ? `${list}-${menu.active}` : undefined}
          onInput={input}
          onBlur={close}
          onMouseUp={detect}
          onMouseDown={(event) => {
            const token =
              event.target instanceof Element && event.target.closest<HTMLElement>("[data-ref]");
            if (!token || !token.parentNode || !root.current) return;
            event.preventDefault();
            root.current.focus();
            caret(token.parentNode, [...token.parentNode.childNodes].indexOf(token) + 1);
          }}
          onMouseOver={(event) => {
            const token =
              event.target instanceof Element && event.target.closest<HTMLElement>("[data-ref]");
            if (token && token.dataset.ref)
              setTip({ path: token.dataset.ref, rect: token.getBoundingClientRect() });
          }}
          onMouseOut={() => setTip(null)}
          onKeyDown={(event) => {
            event.stopPropagation();
            const choice = menu && items[menu.active];
            if (menu && ["ArrowDown", "ArrowUp"].includes(event.key)) {
              event.preventDefault();
              setMenu({
                ...menu,
                active: Math.max(
                  0,
                  Math.min(items.length - 1, menu.active + (event.key === "ArrowDown" ? 1 : -1)),
                ),
              });
            } else if (choice && ["Enter", "Tab"].includes(event.key)) {
              event.preventDefault();
              pick(choice.path);
            } else if (event.key === "Escape") {
              event.preventDefault();
              close();
            } else if (
              event.key === "Backspace" &&
              root.current &&
              removeChipBeforeCaret(root.current)
            ) {
              event.preventDefault();
              emit();
            }
          }}
          onPaste={(event) => {
            event.preventDefault();
            const range = window.getSelection()?.getRangeAt(0);
            if (!range || !root.current?.contains(range.commonAncestorContainer)) return;
            range.deleteContents();
            const text = document.createTextNode(event.clipboardData.getData("text/plain"));
            range.insertNode(text);
            caret(text, text.length);
            input();
          }}
        />
        <button
          ref={anchor}
          type="button"
          className="btn-icon"
          aria-label={`Use a reference for ${label}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const element = root.current;
            if (!element) return;
            element.focus();
            const range = document.createRange();
            range.selectNodeContents(element);
            range.collapse(false);
            const text = document.createTextNode("{");
            range.insertNode(text);
            inserted.current = text;
            caret(text, 1);
            input();
          }}
        >
          {"{}"}
        </button>
      </div>
      {menu && position && (
        <span className="layer-editor-chrome editor-picker" style={position}>
          <ReferenceList id={list} items={items} active={menu.active} onPick={pick} />
        </span>
      )}
      {refsIn(value).length > 0 && (
        <p className="hint mt-1">
          Shows <b>{String(result.value ?? "") || "nothing"}</b> on this image
        </p>
      )}
      <ReferenceIssues issues={result.issues} />
      {tip && !menu && <ReferenceTip {...tip} env={env} />}
    </span>
  );
}
