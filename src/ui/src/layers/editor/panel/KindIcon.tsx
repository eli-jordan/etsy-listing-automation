import type { Kind } from "../../core/types";
import { KIND_ICONS } from "./kindIcons";

export function KindIcon({ kind }: { kind: Kind }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="editor-kind-icon"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={KIND_ICONS[kind]} />
    </svg>
  );
}
