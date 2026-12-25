import { words } from "../../../words";
import type { End } from "../useEnd";
import { Failed } from "./Note";
import { Undo } from "./Undo";

/** Beside *Send*: a press that failed on a listing without a card, else the last approval. */
export function LastNote({
  end: { reviewing, left },
  onGo,
  className,
}: {
  end: End;
  onGo: (row: string) => void;
  className: string;
}) {
  const { refusals, review, last, approve } = reviewing;
  const elsewhere = refusals.filter(({ row }) => !left.some((listing) => listing.row === row));
  if (elsewhere.length > 0)
    return <Failed refusals={elsewhere} listings={review.listings} onGo={onGo} />;
  const undo = () => {
    if (!last) return;
    approve(last, false);
    onGo(last.row);
  };
  return (
    <p role="status" className={`m-0 flex items-center gap-[8px] text-ink-muted ${className}`}>
      {last && <Undo says={`${words(last.name)} approved`} onUndo={undo} />}
    </p>
  );
}
