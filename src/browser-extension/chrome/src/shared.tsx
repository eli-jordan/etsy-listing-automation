// Pieces the panel and the popup share.

/** The app's t-shirt mark, as on the sidebar brand and the prototype's panel. */
export function AppMark() {
  return (
    <span className="sa-mark" aria-hidden="true">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 3 L6 6 L4 8 L5 11 L8 10 L8 20 L16 20 L16 10 L19 11 L20 8 L18 6 L16 3 Q14 5 12 5 Q10 5 8 3 Z" />
      </svg>
    </span>
  );
}

export function minutes(ms: number): string {
  const n = Math.max(0, Math.round(ms / 60_000));
  return n < 1 ? "under a minute" : `${n} min`;
}
