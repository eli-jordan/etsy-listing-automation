const PLACE = "[grid-area:1/1]";

/** Text with room for whatever else it may say, so a change of words moves nothing round it. */
export function Steady({ text, others }: { text: string; others: readonly (string | null)[] }) {
  const unseen = new Set(others.filter((other) => other !== null && other !== text));
  if (unseen.size === 0) return text;
  return (
    <span className="grid min-w-0">
      <span className={PLACE}>{text}</span>
      {[...unseen].map((other) => (
        <span key={other} className={`${PLACE} invisible`} aria-hidden="true">
          {other}
        </span>
      ))}
    </span>
  );
}
