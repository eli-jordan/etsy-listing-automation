import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ReviewListing } from "../../api/batches";
import { useUnsavedWarning } from "../../hooks/useUnsavedWarning";
import { type Field, isTooLong, TITLE_MOST, withWords } from "./reviewRules";
import { useLasting } from "./useLasting";
import { reasonOf, type Reviewing } from "./useReview";

const FIELDS = ["title", "lead"] as const satisfies Field[];
const TOO_LONG = `Etsy allows ${TITLE_MOST} characters in a title.`;

/** A save out this long may never be answered: whoever leaves the review is asked. */
const HANGS_MS = 2_000;

/** What is in a field that is open, or that couldn't be saved. */
interface Draft {
  text: string;
  /** What the listing had before. */
  was: string;
  /** Why it isn't saved, once that was tried. */
  why: string | null;
  /** What the server wouldn't take. Esc goes back to it before it gives the field up. */
  refused: { text: string; why: string } | null;
}

type Texts = Partial<Record<Field, string>>;
type Drafts = Partial<Record<Field, Draft>>;

interface Now {
  row: string | undefined;
  drafts: Drafts;
  cursor: Field | null;
  /** How many saves have no answer yet. */
  out: number;
  /** What each field was last sent with. */
  sent: Texts;
  saved: readonly Field[];
  /** Where the seller goes once everything is saved, and what is done on the way. */
  leaving: { to: string; act: () => void } | null;
  /** How often a key closed a field: the next press may have been meant for the field too. */
  closed: number;
}

const newNow = (row: string | undefined, closed = 0): Now => ({
  row,
  drafts: {},
  cursor: null,
  out: 0,
  sent: {},
  saved: [],
  leaving: null,
  closed,
});

const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ");
const isTyped = (draft: Draft | undefined) => draft !== undefined && draft.text !== draft.was;
const isHeld = (drafts: Drafts) => FIELDS.some((field) => drafts[field] !== undefined);

/** Which drafts can be sent, and which stay in their field with the reason. One that says nothing
 * new is neither, nor is an emptied one: a listing has no use for that, so what was there stays. */
function sorted(listing: ReviewListing, drafts: Drafts): { words: Texts; kept: Drafts } {
  const words: Texts = {};
  const kept: Drafts = {};
  for (const field of FIELDS) {
    const draft = drafts[field];
    const text = draft?.text.trim();
    if (!draft || !text || text === draft.was || text === listing[field]) continue;
    if (field === "title" && isTooLong(text)) kept[field] = { ...draft, why: TOO_LONG };
    else words[field] = text;
  }
  return { words, kept };
}

/** The refused words back in their fields, under what was typed there since. */
function putBack(drafts: Drafts, refused: Texts, before: Texts, why: string): Drafts {
  const back = { ...drafts };
  for (const field of FIELDS) {
    const text = refused[field];
    if (text === undefined) continue;
    const typed = drafts[field]?.text ?? text;
    const was = before[field] ?? "";
    back[field] = { text: typed, was, why: typed === text ? why : null, refused: { text, why } };
  }
  return back;
}

const elementOf = (field: Field) =>
  document.querySelector<HTMLTextAreaElement>(`textarea[data-field="${field}"]`);

/** Leaves a field for the place after it, so Tab goes on from there. */
const goPast = (field: Field) =>
  document.querySelector<HTMLElement>(`[data-after="${field}"]`)?.focus({ preventScroll: true });

/** Puts the cursor at the end of a field. */
export function writeIn(field: Field): void {
  const element = elementOf(field);
  element?.focus({ preventScroll: true });
  element?.setSelectionRange(element.value.length, element.value.length);
}

/** The title and the lead of the listing on screen while they are written. What is typed is saved by
 * Enter and by leaving the field. Until the server has it the review stays on the listing, so no word
 * is lost that the seller didn't give up. */
export function useWords(
  /** As the page shows it, or as it last did when it has left the batch. */
  listing: ReviewListing | undefined,
  saveWords: Reviewing["saveWords"],
  go: (row: string) => void,
) {
  const row = listing?.row;
  const [shown, setShown] = useState(() => newNow(row));
  const now = shown.row === row ? shown : newNow(row);
  // One press can be several events before the page is drawn again: a click on a button leaves the
  // field first, and so does Enter.
  const latest = useRef(shown);
  const read = () => (latest.current.row === row ? latest.current : newNow(row));
  const change = (over: Partial<Now>) => {
    latest.current = { ...read(), ...over };
    setShown(latest.current);
  };
  const setDraft = (field: Field, draft: Draft) =>
    change({ drafts: { ...read().drafts, [field]: draft } });

  function arrive({ to, act }: NonNullable<Now["leaving"]>) {
    act();
    change(newNow(row, read().closed));
    go(to);
  }

  function answered(words: Texts, before: Texts, why: string | null) {
    const { out, drafts, sent, saved, leaving } = read();
    // The page has gone on, or a field was saved again since and its newest words are on the way.
    if (out === 0) return;
    const newest = FIELDS.filter(
      (field) => words[field] !== undefined && words[field] === sent[field],
    );
    if (why === null) {
      change({ out: out - 1, saved: [...saved, ...newest] });
      if (out === 1 && leaving) arrive(leaving);
      return;
    }
    const refused = Object.fromEntries(newest.map((field) => [field, words[field]]));
    change({ out: out - 1, leaving: null, drafts: putBack(drafts, refused, before, why) });
  }

  function save() {
    if (!listing) return;
    const { drafts, out, sent, saved } = read();
    const { words, kept } = sorted(listing, drafts);
    const fields = FIELDS.filter((field) => words[field] !== undefined);
    change({ drafts: kept });
    if (fields.length === 0) return;
    const before = Object.fromEntries(fields.map((field) => [field, drafts[field]?.was]));
    change({
      out: out + 1,
      sent: { ...sent, ...words },
      saved: saved.filter((field) => !fields.includes(field)),
    });
    saveWords(listing, words).then(
      () => answered(words, before, null),
      (failure: unknown) => answered(words, before, reasonOf(failure)),
    );
  }

  /** To another listing, once the server has every word of this one. Another call before that
   * changes where to, and nothing goes while a field has words that can't be saved. */
  function leave(to: string, act: () => void = () => undefined) {
    save();
    const { drafts, out, leaving } = read();
    if (isHeld(drafts)) return;
    const all = () => {
      leaving?.act();
      act();
    };
    if (out === 0) arrive({ to, act: all });
    else change({ leaving: { to, act: all } });
  }

  const isUnsaved = now.out > 0 || FIELDS.some((field) => isTyped(now.drafts[field]));
  const blocked = useUnsavedWarning(isUnsaved);
  const isBlocked = blocked !== null;
  const saveFirst = useEffectEvent(save);
  useLayoutEffect(() => {
    if (isBlocked) saveFirst();
  }, [isBlocked]);
  useEffect(() => {
    if (!isUnsaved) blocked?.proceed();
  }, [isUnsaved, blocked]);
  const hangs = useLasting(isBlocked && now.out > 0, HANGS_MS);
  const isStuck = isBlocked && now.out === 0 && FIELDS.some((field) => now.drafts[field]?.why);

  const typed = Object.fromEntries(
    FIELDS.map((field) => [field, now.drafts[field]?.text]).filter(([, text]) => text?.trim()),
  ) as Texts;

  return {
    /** The listing as it will be with what is typed. */
    listing: listing && withWords(listing, typed),
    cursor: now.cursor,
    closed: now.closed,
    isUnsaved,
    /** The words of this listing have been opened: the page keeps its sizes until the next. */
    isTouched: now.cursor !== null || now.saved.length > 0 || isUnsaved,
    /** The listing the review goes to once everything is saved. */
    leavingTo: now.leaving?.to ?? null,
    leave,
    /** Leaving the review has to be confirmed. */
    asks: blocked !== null && (hangs || isStuck) ? blocked : null,
    fieldOf(field: Field) {
      const draft = now.drafts[field];
      const giveUp = () => {
        change({ drafts: { ...read().drafts, [field]: undefined }, closed: read().closed + 1 });
        goPast(field);
      };
      return {
        draft,
        hasCursor: now.cursor === field,
        isSaved: now.saved.includes(field),
        open() {
          const text = listing?.[field] ?? "";
          const { drafts } = read();
          change({
            cursor: field,
            leaving: null,
            drafts: {
              ...drafts,
              [field]: drafts[field] ?? { text, was: text, why: null, refused: null },
            },
          });
        },
        type(element: HTMLTextAreaElement) {
          const { value, selectionEnd } = element;
          const text = oneLine(value);
          if (text !== value) {
            const cursor = oneLine(value.slice(0, selectionEnd)).length;
            element.value = text;
            element.setSelectionRange(cursor, cursor);
          }
          const { was = text, refused = null } = read().drafts[field] ?? {};
          setDraft(field, { text, was, why: null, refused });
        },
        /** The field lost the cursor. */
        left() {
          change({ cursor: null });
          // The question whether to leave without them has taken the cursor.
          if (!isBlocked) save();
        },
        enter() {
          save();
          if (read().drafts[field]) return;
          change({ closed: read().closed + 1 });
          goPast(field);
        },
        escape() {
          const { was = "", text, refused = null } = read().drafts[field] ?? {};
          if (refused && refused.text !== text)
            return setDraft(field, { ...refused, was, refused });
          giveUp();
        },
        /** What the listing has stands there again. */
        putBack: giveUp,
      };
    },
  };
}

export type Wording = ReturnType<typeof useWords>;
