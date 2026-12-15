import type { Env, Kind } from "../../core/types";
import { KIND_ICONS, refLook } from "./kindIcons";

export function KindIcon({ kind }: { kind: Kind }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="editor-kind-icon" data-kind={kind}>
      <path d={KIND_ICONS[kind]} />
    </svg>
  );
}

/** What a reference's chip starts with: a colour itself, else the icon of its kind. */
export function RefIcon({ path, env, slot }: { path: string; env: Env; slot: Kind }) {
  const { kind, colour } = refLook(path, env, slot);
  if (colour === undefined) return <KindIcon kind={kind} />;
  return <span className="editor-ref-dot" style={{ background: colour }} />;
}
