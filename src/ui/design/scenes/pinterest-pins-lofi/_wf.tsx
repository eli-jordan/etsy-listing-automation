// Lo-fi primitives for the pin-review wireframes: grayscale, system font, 1px borders.
import type { CSSProperties, ReactNode } from "react";

export const wf: Record<string, CSSProperties> = {
  page: { minHeight: 844, background: "#fff", color: "#222", font: "14px/1.4 system-ui, sans-serif", padding: "48px 14px 110px", position: "relative" },
  box: { border: "1px solid #999", background: "#e6e6e6", display: "grid", placeItems: "center", color: "#666", fontSize: 12 },
  row: { display: "flex", gap: 10, alignItems: "flex-start", border: "1px solid #bbb", padding: 8, marginBottom: 8 },
  btn: { border: "1px solid #555", background: "#fff", padding: "6px 10px", fontSize: 13, cursor: "pointer" },
  bar: { position: "absolute", left: 10, right: 10, bottom: 14, border: "1px solid #555", background: "#f4f4f4", padding: 10, display: "flex", justifyContent: "space-between", alignItems: "center" },
  h1: { fontSize: 20, fontWeight: 700, margin: "0 0 4px" },
  muted: { color: "#666", fontSize: 12 },
};

export function Box({ label, w, h, style }: { label: string; w?: number | string; h?: number | string; style?: CSSProperties }) {
  return <div style={{ ...wf.box, width: w, height: h, ...style }}>{label}</div>;
}

export function Btn({ children, goto }: { children: ReactNode; goto?: string }) {
  return (
    <button type="button" className="wf-btn" style={wf.btn} data-goto={goto}>
      {children}
    </button>
  );
}

export const WF_CSS = `.wf-btn:hover{background:#e8e8e8!important}`;
