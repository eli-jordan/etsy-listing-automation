// SPIKE, throwaway. Reference UI: the chip input for templates, the `{` autocomplete, single-value
// chips, and the `{}` picker every bindable control gets. Values stay plain strings ("Hi {listing.name}!");
// the input renders chips from them and serialises its DOM back.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { catalogue, describeRef, envFor, escapeLit, evaluate, parse, refOf } from "../core/refs.js";
import { varsFor } from "../core/resolve.js";
import { Icon } from "./icons.jsx";
import { ctxOf, get, setUi, useStore } from "./store.js";

const TYPE_ICON = { text: "type", number: "hash", colour: "palette", image: "image", font: "font", visible: "eye" };
const KIND_WORD = { text: "text", number: "number", colour: "colour", image: "image", font: "font", visible: "show / hide" };
const ZW = "​";

/** What references resolve against here: the current image (or the preset's preview image). */
export function useRefEnv(where) {
  useStore((s) => s.doc);
  useStore((s) => s.ui.imageKey);
  useStore((s) => s.ui.previewKey);
  const s = get();
  const ctx = ctxOf(s);
  const vars = where === "preset" && s.doc.draft ? varsFor(s.doc.draft) : [];
  return { ctx, where, vars };
}

const prettyPath = (path) => path.split(".").pop().replaceAll("_", " ");

/** A reference's label, type, current value and state ("ok" | "missing" | "error"). */
export function inspect(path, env) {
  const info = describeRef(path, env.ctx, env.vars);
  const kind = info && !info.raw ? info.type : "text";
  const r = evaluate(refOf(path), kind, envFor(env.ctx, { where: env.where, vars: env.vars }));
  const err = r.issues.find((i) => i.level === "error");
  const warn = r.issues.find((i) => i.level === "warning");
  return {
    path,
    label: info?.label ?? prettyPath(path),
    group: info?.group,
    type: info?.type ?? "text",
    value: r.value,
    state: err ? "error" : warn ? "missing" : "ok",
    message: (err ?? warn)?.message,
  };
}

function ValuePreview({ type, value, long }) {
  if (value === undefined || value === null || value === "") return <span className="vp vp-none">No value</span>;
  if (type === "colour")
    return (
      <span className="vp vp-colour">
        <i style={{ background: value }} />
        {value}
      </span>
    );
  if (type === "image") return <img className={`vp-img ${long ? "big" : ""}`} src={value} alt="" />;
  if (type === "visible") return <span className="vp">{value ? "Shown" : "Hidden"}</span>;
  if (type === "font") return <span className="vp vp-text" style={{ fontFamily: `'${value}', system-ui` }}>{value}</span>;
  const t = String(value);
  return <span className="vp vp-text">{long ? t : t.length > 28 ? `${t.slice(0, 27)}…` : t}</span>;
}

/** Hover card: what a chip shows on this image. */
function Tip({ tip }) {
  if (!tip) return null;
  const r = tip.info;
  return (
    <div className="ref-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
      <div className="ref-tip-head">
        <b>{r.label}</b>
        <code>{r.path}</code>
      </div>
      <div className="ref-tip-value">
        <ValuePreview type={r.type} value={r.value} long />
      </div>
      {r.message && <div className={`ref-tip-msg ${r.state}`}>{r.message}</div>}
    </div>
  );
}

// ---- the list of references ----------------------------------------------------------------------

function filterItems(all, query) {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const hit = (i) => words.every((w) => i.label.toLowerCase().includes(w) || i.path.toLowerCase().includes(w));
  return all.filter((i) => (i.raw ? q.length >= 2 && hit(i) : !words.length || hit(i))).slice(0, 80);
}

function RefList({ items, active, onPick, onActive, empty }) {
  const list = useRef(null);
  useEffect(() => {
    list.current?.querySelector(".ref-item.on")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  if (!items.length) return <div className="ref-empty">{empty}</div>;
  let group = null;
  return (
    <div className="ref-list" ref={list} role="listbox">
      {items.map((it, i) => {
        const head = it.group !== group ? (group = it.group) : null;
        return (
          <div key={it.path}>
            {head && <div className="ref-group">{head}</div>}
            <button
              type="button"
              role="option"
              aria-selected={i === active}
              className={`ref-item ${i === active ? "on" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(it);
              }}
              onMouseEnter={() => onActive?.(i)}
            >
              <span className={`ref-ic t-${it.type}`}>
                <Icon name={TYPE_ICON[it.type]} size={13} />
              </span>
              <span className="ref-item-text">
                <span className="ref-item-label">{it.label}</span>
                <code>{it.path}</code>
              </span>
              <span className="ref-item-value">
                <ValuePreview type={it.type} value={it.value} />
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function emptyText(where, slot, query) {
  if (query) return `Nothing matches “${query}”`;
  if (where === "preset")
    return (
      <>
        <b>No {KIND_WORD[slot ?? "text"]} variables yet.</b>
        <span>Presets use their own variables. Add one in the preset’s Variables list.</span>
        <button type="button" className="link" onMouseDown={(e) => (e.preventDefault(), setUi({ selection: [], editing: null }))}>
          Open Variables
        </button>
      </>
    );
  return `No ${KIND_WORD[slot ?? "text"]} references on this listing`;
}

/** The `{}` button: pick one reference that fits `slot`. */
export function RefButton({ slot, where, onPick, bound = false, title, className = "" }) {
  const [open, setOpen] = useState(false);
  const env = useRefEnv(where);
  const wrap = useRef(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const items = useMemo(() => (open ? filterItems(catalogue({ ctx: env.ctx, where, slot, vars: env.vars }), query) : []), [open, query, env.ctx?.image?.key, env.vars, where, slot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const away = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  const pick = (it) => {
    onPick(it.path);
    setOpen(false);
  };
  return (
    <span className={`ref-btn-wrap ${className}`} ref={wrap}>
      <button
        type="button"
        className={`ref-btn ${bound ? "bound" : ""} ${open ? "open" : ""}`}
        aria-label={title ?? "Use a reference"}
        title={title ?? (where === "preset" ? "Use a variable" : "Use a reference")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setOpen((o) => !o);
          setQuery("");
          setActive(0);
        }}
      >
        <Icon name="variable" size={13} stroke={1.9} />
      </button>
      {open && (
        <div className="ref-pop" onKeyDown={(e) => e.stopPropagation()}>
          <div className="ref-search">
            <Icon name="search" size={14} />
            <input
              autoFocus
              value={query}
              placeholder={where === "preset" ? "Variables" : "Search listing data"}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(items.length - 1, a + 1)));
                if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(0, a - 1)));
                if (e.key === "Enter" && items[active]) (e.preventDefault(), pick(items[active]));
                if (e.key === "Escape") setOpen(false);
              }}
            />
          </div>
          <RefList items={items} active={active} onActive={setActive} onPick={pick} empty={emptyText(where, slot, query)} />
        </div>
      )}
    </span>
  );
}

/** One reference as a value: a chip, with × to go back to a literal. */
export function RefChip({ path, where, onRemove }) {
  const env = useRefEnv(where);
  const r = inspect(path, env);
  const [tip, setTip] = useState(null);
  const ref = useRef(null);
  return (
    <span className="ref-solo-wrap">
      <span
        ref={ref}
        className={`rchip rchip-solo s-${r.state}`}
        onMouseEnter={() => setTip({ info: r, x: 0, y: (ref.current?.offsetHeight ?? 24) + 6 })}
        onMouseLeave={() => setTip(null)}
      >
        <ChipIcon type={r.type} value={r.value} />
        <span className="rchip-label">{r.label}</span>
        {onRemove && (
          <button type="button" className="rchip-x" aria-label={`Stop using ${r.label}`} onClick={onRemove}>
            <Icon name="x" size={11} stroke={2.2} />
          </button>
        )}
      </span>
      <Tip tip={tip} />
    </span>
  );
}

function ChipIcon({ type, value }) {
  if (type === "colour" && value) return <i className="rchip-dot" style={{ background: value }} />;
  if (type === "image" && value) return <img className="rchip-thumb" src={value} alt="" />;
  return (
    <span className="rchip-ic">
      <Icon name={TYPE_ICON[type] ?? "type"} size={11} stroke={2.1} />
    </span>
  );
}

// ---- the chip input ------------------------------------------------------------------------------

const ICON_PATHS = {
  text: '<path d="M5 7V5h14v2M12 5v14m-3 0h6"/>',
  number: '<path d="M9.5 4l-2 16m9-16l-2 16M5 9h15M4 15h15"/>',
  visible: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-9 8.5"/>',
  colour: '<circle cx="12" cy="12" r="7"/>',
};

function makeChip(path, env) {
  const r = inspect(path, env);
  const chip = document.createElement("span");
  chip.className = `rchip s-${r.state}`;
  chip.contentEditable = "false";
  chip.dataset.ref = path;
  if (r.type === "colour" && r.value) {
    const dot = document.createElement("i");
    dot.className = "rchip-dot";
    dot.style.background = r.value;
    chip.append(dot);
  } else {
    const ic = document.createElement("span");
    ic.className = "rchip-ic";
    ic.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[r.type] ?? ICON_PATHS.text}</svg>`;
    chip.append(ic);
  }
  const label = document.createElement("span");
  label.className = "rchip-label";
  label.textContent = r.label;
  chip.append(label);
  return chip;
}

function renderInto(root, value, env) {
  root.textContent = "";
  for (const p of parse(value)) root.append(p.ref ? makeChip(p.ref, env) : document.createTextNode(p.lit));
  // Lets the caret sit after a trailing chip.
  if (root.lastChild?.dataset?.ref) root.append(document.createTextNode(ZW));
}

function serializeDom(node, top = true) {
  let out = "";
  const kids = [...node.childNodes];
  // Chrome keeps a placeholder <br> after a trailing line break.
  if (top && kids.at(-1)?.nodeName === "BR") kids.pop();
  for (const c of kids) {
    if (c.nodeType === 3) out += escapeLit(c.data.replaceAll(ZW, ""));
    else if (c.dataset?.ref) out += `{${c.dataset.ref}}`;
    else if (c.nodeName === "BR") out += "\n";
    else {
      if ((c.nodeName === "DIV" || c.nodeName === "P") && out && !out.endsWith("\n")) out += "\n";
      out += serializeDom(c, false);
    }
  }
  return out;
}

const caretTo = (node, offset) => {
  const sel = window.getSelection();
  const r = document.createRange();
  r.setStart(node, offset);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
};

/** The chip right before a collapsed caret (skipping zero-width spacers), or null. */
function chipBeforeCaret(root) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !sel.isCollapsed || !root.contains(sel.anchorNode)) return null;
  const node = sel.anchorNode;
  const off = sel.anchorOffset;
  if (node.nodeType === 3) {
    if (node.data.slice(0, off).replaceAll(ZW, "") !== "") return null;
    const prev = node.previousSibling;
    return prev?.dataset?.ref ? { chip: prev, spacer: node, off } : null;
  }
  const prev = node.childNodes[off - 1];
  if (prev?.dataset?.ref) return { chip: prev };
  if (prev?.nodeType === 3 && prev.data.replaceAll(ZW, "") === "" && prev.previousSibling?.dataset?.ref) return { chip: prev.previousSibling, spacer: prev, off: prev.data.length };
  return null;
}

/**
 * A text template with chips. Typing `{` opens the reference list (filtered as you type); the `{}`
 * button opens the same list. Backspace removes a whole chip; hovering one shows its value here.
 */
export function RefInput({ value, onChange, where, slot = "text", multiline = false, placeholder, label }) {
  const env = useRefEnv(where);
  const root = useRef(null);
  const wrap = useRef(null);
  const last = useRef(null);
  const inserted = useRef(false);
  const [menu, setMenu] = useState(null);
  const [tip, setTip] = useState(null);
  const sig = parse(value)
    .filter((p) => p.ref)
    .map((p) => {
      const r = inspect(p.ref, env);
      return `${p.ref}:${r.label}:${r.state}:${r.type === "colour" ? r.value : ""}`;
    })
    .join("|");

  useLayoutEffect(() => {
    const el = root.current;
    const focused = document.activeElement === el;
    if (value === last.current && (focused || el.dataset.sig === sig)) return;
    renderInto(el, value ?? "", env);
    el.dataset.sig = sig;
    last.current = value;
  });

  const all = useMemo(() => (menu ? catalogue({ ctx: env.ctx, where, slot, vars: env.vars }) : []), [!!menu, env.ctx?.image?.key, env.vars, where, slot]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = menu ? filterItems(all, menu.query) : [];

  const emit = () => {
    // Trailing line breaks are contenteditable placeholders, never something to draw.
    let v = serializeDom(root.current).replace(/\n+$/, "");
    if (!multiline) v = v.replaceAll("\n", " ");
    last.current = v;
    onChange(v);
  };

  const detect = () => {
    const sel = window.getSelection();
    const node = sel.anchorNode;
    if (!sel.rangeCount || !sel.isCollapsed || !root.current.contains(node) || node.nodeType !== 3) return setMenu(null);
    const before = node.data.slice(0, sel.anchorOffset).replaceAll(ZW, "");
    const m = /(^|[^{])\{([A-Za-z0-9_.\- ]{0,40})$/.exec(before);
    if (!m) {
      inserted.current = false;
      return setMenu(null);
    }
    const len = m[2].length + 1;
    const end = sel.anchorOffset;
    // Offsets in the node (zero-width spacers included): walk back over the query and the brace.
    let start = end;
    for (let n = 0; n < len && start > 0; ) if (node.data[--start] !== ZW) n++;
    setMenu((prev) => ({ query: m[2], node, start, end, active: prev && prev.query === m[2] ? prev.active : 0 }));
  };

  const close = (removeBrace) => {
    if (removeBrace && inserted.current && menu?.node?.isConnected && menu.node.data[menu.start] === "{") {
      menu.node.deleteData(menu.start, 1);
      emit();
    }
    inserted.current = false;
    setMenu(null);
  };

  // Swap node.data[start, end) for a chip, caret after it.
  const chipAt = (path, node, start, end) => {
    const chip = makeChip(path, env);
    const spacer = document.createTextNode(ZW);
    if (node?.isConnected) {
      const rest = node.splitText(start);
      rest.deleteData(0, end - start);
      rest.parentNode.insertBefore(chip, rest);
      rest.parentNode.insertBefore(spacer, rest);
    } else root.current.append(chip, spacer);
    caretTo(spacer, 1);
  };

  const pick = (it) => {
    const m = menu;
    inserted.current = false;
    setMenu(null);
    chipAt(it.path, m?.node, m?.start, m?.end);
    emit();
  };

  // A reference typed out in full ({listing.x} or {var.x}) becomes a chip on its closing brace.
  const chipTyped = () => {
    const sel = window.getSelection();
    const node = sel.anchorNode;
    if (!sel.rangeCount || !sel.isCollapsed || node?.nodeType !== 3 || !root.current.contains(node)) return false;
    const m = /(^|[^{])\{((?:listing|var)\.[A-Za-z0-9_.-]+)\}$/.exec(node.data.slice(0, sel.anchorOffset));
    if (!m) return false;
    inserted.current = false;
    setMenu(null);
    chipAt(m[2], node, sel.anchorOffset - m[2].length - 2, sel.anchorOffset);
    return true;
  };

  const openFromButton = () => {
    const el = root.current;
    if (document.activeElement !== el) {
      el.focus();
      caretTo(el, el.childNodes.length);
    }
    inserted.current = true;
    document.execCommand("insertText", false, "{");
  };

  return (
    <div className={`ref-input-wrap ${multiline ? "multi" : ""}`} ref={wrap}>
      <div className="ref-input-box">
        <div
          ref={root}
          className="ref-input"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label={label}
          aria-multiline={multiline}
          data-placeholder={placeholder ?? (where === "preset" ? "Type, or { for a variable" : "Type, or { for listing data")}
          spellCheck={false}
          onInput={() => {
            const chipped = chipTyped();
            emit();
            if (!chipped) detect();
          }}
          onKeyUp={(e) => /Arrow|Home|End/.test(e.key) && detect()}
          onMouseUp={detect}
          onBlur={() => close(true)}
          onMouseDown={(e) => {
            // A chip isn't editable: clicking one puts the caret right after it in this input.
            const chip = e.target.closest?.(".rchip");
            if (!chip) return;
            e.preventDefault();
            root.current.focus();
            const parent = chip.parentNode;
            caretTo(parent, [...parent.childNodes].indexOf(chip) + 1);
            detect();
          }}
          onPaste={(e) => {
            e.preventDefault();
            const t = e.clipboardData.getData("text/plain");
            document.execCommand("insertText", false, multiline ? t : t.replace(/\n/g, " "));
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            setTip(null);
            if (menu) {
              if (e.key === "ArrowDown") return (e.preventDefault(), setMenu({ ...menu, active: Math.min(items.length - 1, menu.active + 1) }));
              if (e.key === "ArrowUp") return (e.preventDefault(), setMenu({ ...menu, active: Math.max(0, menu.active - 1) }));
              if ((e.key === "Enter" || e.key === "Tab") && items[menu.active]) return (e.preventDefault(), pick(items[menu.active]));
              if (e.key === "Escape") return (e.preventDefault(), close(true));
            }
            if (e.key === "Backspace") {
              const hit = chipBeforeCaret(root.current);
              if (hit) {
                e.preventDefault();
                const parent = hit.chip.parentNode;
                const at = [...parent.childNodes].indexOf(hit.chip);
                hit.chip.remove();
                if (hit.spacer) {
                  hit.spacer.data = hit.spacer.data.slice(0, hit.off).replaceAll(ZW, "") + hit.spacer.data.slice(hit.off);
                  caretTo(hit.spacer, 0);
                } else caretTo(parent, at);
                emit();
                return;
              }
            }
            if (e.key === "Enter") {
              e.preventDefault();
              if (multiline && !e.ctrlKey && !e.metaKey) document.execCommand("insertLineBreak");
              else root.current.blur();
            }
            if (e.key === "Escape") root.current.blur();
          }}
          onMouseOver={(e) => {
            const chip = e.target.closest?.(".rchip");
            if (!chip) return;
            const a = chip.getBoundingClientRect();
            const b = wrap.current.getBoundingClientRect();
            setTip({ info: inspect(chip.dataset.ref, env), x: Math.max(0, Math.min(a.left - b.left, b.width - 230)), y: a.bottom - b.top + 6 });
          }}
          onMouseOut={(e) => e.target.closest?.(".rchip") && !e.relatedTarget?.closest?.(".rchip") && setTip(null)}
        />
        <button
          type="button"
          className={`ref-btn in-input ${menu ? "open" : ""}`}
          title={where === "preset" ? "Insert a variable" : "Insert listing data"}
          aria-label={where === "preset" ? "Insert a variable" : "Insert listing data"}
          onMouseDown={(e) => {
            e.preventDefault();
            if (menu) close(true);
            else openFromButton();
          }}
        >
          <Icon name="variable" size={13} stroke={1.9} />
        </button>
      </div>
      {menu && (
        <div className="ref-pop ref-pop-inline">
          <div className="ref-pop-hint">
            {menu.query ? (
              <>
                Matching <b>{menu.query}</b>
              </>
            ) : where === "preset" ? (
              "Variables"
            ) : (
              "Listing data"
            )}
            <span>↑↓ · Enter</span>
          </div>
          <RefList items={items} active={menu.active} onActive={(i) => setMenu({ ...menu, active: i })} onPick={pick} empty={emptyText(where, slot, menu.query)} />
        </div>
      )}
      {!menu && <Tip tip={tip} />}
    </div>
  );
}
