// SPIKE, throwaway. Google Fonts picker: searchable, each name in its own face, featured first.
import { useEffect, useMemo, useRef, useState } from "react";
import { FEATURED_FONTS } from "../core/model.js";
import { ensureFont, fontCatalogue, previewFamily, previewFont } from "./assets.js";
import { Icon } from "./icons.jsx";

function FontRow({ family, category, on, onPick }) {
  const ref = useRef(null);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        previewFont(family);
        io.disconnect();
      }
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [family]);
  return (
    <button ref={ref} type="button" className={`font-row ${on ? "on" : ""}`} onClick={() => onPick(family)}>
      <span className="font-name" style={{ fontFamily: `'${previewFamily(family)}', system-ui` }}>
        {family}
      </span>
      <span className="font-cat">{category}</span>
      {on && <Icon name="check" size={15} />}
    </button>
  );
}

export default function FontPicker({ value, onChange }) {
  const [open, setOpen] = useState(null); // the popup's fixed position while open
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(null);
  const [limit, setLimit] = useState(60);
  const box = useRef(null);
  useEffect(() => {
    if (open && !all) fontCatalogue().then(setAll);
  }, [open, all]);
  useEffect(() => {
    if (!open) return;
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(null);
    // Fixed to the window, so it would drift if the panel under it scrolled: close instead.
    const scrolled = (e) => box.current && !box.current.contains(e.target) && setOpen(null);
    window.addEventListener("pointerdown", away);
    window.addEventListener("scroll", scrolled, true);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("scroll", scrolled, true);
    };
  }, [open]);
  useEffect(() => previewFont(value), [value]);

  const byName = useMemo(() => new Map((all ?? []).map((f) => [f.f, f])), [all]);
  const matches = useMemo(() => {
    if (!all) return [];
    const q = query.trim().toLowerCase();
    return q ? all.filter((f) => f.f.toLowerCase().includes(q)) : all;
  }, [all, query]);

  const pick = (family) => {
    ensureFont(family, 400);
    ensureFont(family, 700);
    onChange(family);
    setOpen(null);
    setQuery("");
  };

  // Fixed to the window so the panel's scrolling and clipping can't cut it off: below the button when
  // it fits, otherwise above, right edges aligned (kept on screen).
  const place = (btn) => {
    const r = btn.getBoundingClientRect();
    const h = 400;
    const top = r.bottom + 6 + h <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - h);
    const width = Math.min(300, window.innerWidth - 16);
    return { top, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)) };
  };

  return (
    <div className="font-picker" ref={box}>
      <button type="button" className="font-current" onClick={(e) => { const b = e.currentTarget; setOpen((o) => (o ? null : place(b))); }}>
        <span style={{ fontFamily: `'${previewFamily(value)}', '${value}', system-ui` }}>{value}</span>
        <Icon name="chevronDown" size={15} />
      </button>
      {open && (
        <div className="font-pop" style={open} onKeyDown={(e) => e.stopPropagation()}>
          <div className="font-search">
            <Icon name="search" size={15} />
            <input autoFocus placeholder={all ? `Search ${all.length.toLocaleString()} Google fonts` : "Loading fonts…"} value={query} onChange={(e) => { setQuery(e.target.value); setLimit(60); }} />
          </div>
          <div className="font-list" onScroll={(e) => {
            const t = e.currentTarget;
            if (t.scrollTop + t.clientHeight > t.scrollHeight - 200) setLimit((l) => l + 60);
          }}>
            {!query && (
              <>
                <div className="font-group">Featured</div>
                {FEATURED_FONTS.map((f) => (
                  <FontRow key={`f-${f}`} family={f} category={byName.get(f)?.c ?? ""} on={f === value} onPick={pick} />
                ))}
                <div className="font-group">All fonts</div>
              </>
            )}
            {matches.slice(0, limit).map((f) => (
              <FontRow key={f.f} family={f.f} category={f.c} on={f.f === value} onPick={pick} />
            ))}
            {all && !matches.length && <div className="empty-note">No font called "{query}"</div>}
          </div>
        </div>
      )}
    </div>
  );
}
