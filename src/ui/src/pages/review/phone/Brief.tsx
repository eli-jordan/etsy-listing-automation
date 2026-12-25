import { type NoteProps, noteOf } from "../noteOf";
import { SAYS, TAKES_BACK } from "./look";

/** A press that takes something back or puts it off, by what it is about. */
export function BriefButton({
  does,
  what,
  name,
  onPress,
}: {
  does: string;
  what: string;
  name: string;
  onPress: () => void;
}) {
  return (
    <button type="button" aria-label={name} onClick={onPress} className={TAKES_BACK}>
      <b className="text-[15px] text-accent-700">{does}</b>
      <span className="max-w-full truncate">{what}</span>
    </button>
  );
}

/** What stands beside the button at a phone's foot: what holds the listing back, or the way to take
 * back the last answer or approval. */
export function Brief({ applies, listing, reviewing, isWriting, once, onGo, onSkip }: NoteProps) {
  if (isWriting) return null;
  if (applies.is === "words")
    return <BriefButton does="Skip" what="for now" name="Skip for now" onPress={onSkip} />;
  const { says, what = "", onUndo } = noteOf(applies, listing, reviewing, once, onGo);
  return (
    <div role="status" className="contents">
      {onUndo && (
        <BriefButton does="Undo" what={what} name={`${says ?? ""}. Undo`} onPress={onUndo} />
      )}
      {says !== null && !onUndo && <span className={SAYS}>{says}</span>}
    </div>
  );
}
