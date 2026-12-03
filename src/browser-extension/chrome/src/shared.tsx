// Pieces the assist and the popup share.

/** The app's t-shirt mark, as on the sidebar brand and the prototype's panel. */
export function AppMark({ size = 15 }: { size?: number }) {
  return (
    <span className="sa-mark" aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 3 L6 6 L4 8 L5 11 L8 10 L8 20 L16 20 L16 10 L19 11 L20 8 L18 6 L16 3 Q14 5 12 5 Q10 5 8 3 Z" />
      </svg>
    </span>
  );
}

/** Line icons in one 2px stroke (the frames use Phosphor; the extension draws its few). */
const PATHS = {
  refresh: "M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  caretDown: "M6 9l6 6 6-6",
  caretUp: "M6 15l6-6 6 6",
  caretRight: "M9 6l6 6-6 6",
  check: "M5 12l5 5L20 7",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  paperclip: "M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7",
  plug: "M9 2v5M15 2v5M7 7h10v4a5 5 0 0 1-10 0zM12 16v6",
  close: "M6 6l12 12M18 6L6 18",
  alert: "M12 7v6M12 16.5v.5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 15 }: { name: IconName; size?: number }) {
  return (
    <svg className="sa-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function minutes(ms: number): string {
  const n = Math.max(0, Math.round(ms / 60_000));
  return n < 1 ? "under a minute" : `${n} min`;
}

export const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
