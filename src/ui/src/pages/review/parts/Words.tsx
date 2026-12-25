import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { Fragment, type KeyboardEvent, type ReactNode, useCallback } from "react";
import type { ReviewListing } from "../../../api/batches";
import { ErrorText } from "../../../components/ui/ErrorText";
import { type Field, isTooLong, TITLE_MOST } from "../reviewRules";
import type { Wording } from "../useWords";

const KEPT_WHOLE = "T-Shirt";

/** The text, never broken at the hyphen of "T-Shirt". */
function Joined({ text }: { text: string }) {
  return text.split(KEPT_WHOLE).map((part, at) => (
    <Fragment key={at}>
      {at > 0 && <span className="whitespace-nowrap">{KEPT_WHOLE}</span>}
      {part}
    </Fragment>
  ));
}

function Missing({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-[8px] text-warning-ink">
      <WarningIcon weight="fill" className="flex-none" aria-hidden="true" />
      {children}
    </span>
  );
}

const PILL =
  "rounded-pill border-[1.5px] px-[8px] [background:var(--color-neutral-100)] [font:600_11px/17px_var(--font-body)]";

/** On the edge of the field, where the eyes are while it is typed in. */
function Edge({ why, onPutBack }: { why: string | null; onPutBack: () => void }) {
  if (why === null)
    return (
      <span
        data-keys
        className={`pointer-events-none border-accent whitespace-nowrap text-ink-muted ${PILL}`}
      >
        Enter saves, Esc cancels
      </span>
    );
  return (
    <span
      className={`flex items-center gap-[8px] border-danger-700 ${PILL} rounded-[10px]`}
      // The cursor stays in the field, which would be saved again on losing it.
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <ErrorText inline className="[font:inherit]">
        Not saved. {why.replace(/[^.!?]$/, "$&.")}
      </ErrorText>
      <button
        type="button"
        className="btn-link flex-none [font:inherit] underline"
        onClick={onPutBack}
      >
        Put it back
      </button>
    </span>
  );
}

/** Beside the text, in the room it leaves: how to change it, that it was, or how long it is. */
function Sign({ count, isSaved, name }: { count: number | null; isSaved: boolean; name: string }) {
  if (count !== null)
    return (
      <span className="pointer-events-none absolute top-[7px] right-[clamp(3px,var(--title-room,44px)-33px,7px)] z-2 grid text-right text-[11px] leading-[14px] text-ink-soft">
        <b
          className={`tabular-nums ${count > TITLE_MOST ? "text-danger-700" : "text-[color:var(--color-text)]"}`}
        >
          {count}
        </b>{" "}
        of {TITLE_MOST}
      </span>
    );
  return (
    <span
      title={isSaved ? "Saved" : `Edit the ${name}`}
      className="pointer-events-none absolute top-[9px] right-0 text-[15px] leading-none text-neutral-700 group-hover/word:text-accent"
    >
      {isSaved ? (
        <CheckIcon weight="bold" className="text-accent-2-700" aria-hidden="true" />
      ) : (
        <PencilSimpleIcon aria-hidden="true" />
      )}
    </span>
  );
}

const OPEN =
  "[scrollbar-width:thin] [background:var(--color-neutral-100)] text-text [field-sizing:content]";
const CLOSED = "cursor-text overflow-hidden bg-transparent text-transparent";

/** What the field is drawn as: read, written in, or wrong. */
function lookOf(field: Field, value: string, draft: { why: string | null } | undefined) {
  const isTitle = field === "title";
  const isOver = isTitle && isTooLong(value);
  const isWrong = draft !== undefined && (isOver || draft.why !== null);
  return {
    isWrong,
    ring: isWrong ? "var(--color-danger-700)" : "var(--color-accent)",
    count: isOver || (isTitle && draft) ? [...value].length : null,
  };
}

/** Text that is written where it stands. The field lies over the words, so a press puts the cursor
 * where it was, and is drawn over what is under it while it is open, so that nothing moves however
 * many lines it takes. */
function Word({
  field,
  name,
  text,
  wording,
  font,
  className = "",
  children,
}: {
  field: Field;
  name: string;
  text: string;
  wording: Wording;
  /** Of the words and the field alike, with the room at their right. */
  font: string;
  className?: string;
  /** The words as they are read. */
  children: ReactNode;
}) {
  const { draft, hasCursor, isSaved, open, type, left, enter, escape, putBack } =
    wording.fieldOf(field);
  const isTitle = field === "title";
  const value = draft?.text ?? text;
  const why = draft?.why ?? null;
  const isOpen = draft !== undefined;
  const { isWrong, ring, count } = lookOf(field, value, draft);
  // No lower than the end of what holds it, where that is a place that stays. What is more scrolls
  // in the field.
  const fit = useCallback(
    (element: HTMLTextAreaElement | null) => {
      if (!element || !isOpen) return;
      const end = element.closest("[data-ends-words]")?.getBoundingClientRect().bottom ?? 0;
      const room = end - element.getBoundingClientRect().top - 14;
      if (room > 0) element.style.maxHeight = `${Math.round(room)}px`;
      return () => void element.style.removeProperty("max-height");
    },
    [isOpen],
  );
  const does = new Map([
    ["Enter", enter],
    ["Escape", escape],
  ]);
  const onKeyDown = (event: KeyboardEvent) => {
    const act = does.get(event.key);
    if (!act || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!event.repeat) act();
  };
  return (
    <div
      className={`group/word relative -ml-[10px] rounded-[8px] pl-[10px] hover:[background:var(--color-neutral-200)] ${isOpen ? "z-1" : ""} ${className}`}
    >
      {children}
      <div className={`absolute inset-x-0 top-0 flex ${isOpen ? "min-h-full" : "h-full"}`}>
        <textarea
          ref={fit}
          rows={1}
          data-field={field}
          aria-label={name}
          aria-invalid={isWrong || undefined}
          enterKeyHint="done"
          // "Comfort Colors" is in every title, and a dictionary marks it each time.
          spellCheck={!isTitle}
          value={value}
          onFocus={open}
          onBlur={left}
          onChange={(event) => type(event.currentTarget)}
          onKeyDown={onKeyDown}
          // Its edge, and past that the page's colour over half a line of what is under it.
          style={isOpen ? { boxShadow: `0 0 0 2px ${ring}, 0 0 0 8px var(--color-bg)` } : undefined}
          className={`m-0 block w-full resize-none rounded-[8px] border-0 pl-[10px] [outline:none] [text-wrap:pretty] ${font} ${isOpen ? OPEN : CLOSED}`}
        />
        {isOpen && (hasCursor || why !== null) && (
          <div
            className={`absolute right-[12px] z-2 flex max-w-[calc(100%-24px)] ${isTitle ? "top-full -mt-[9px]" : "bottom-full -mb-[9px]"}`}
          >
            <Edge why={why} onPutBack={putBack} />
          </div>
        )}
      </div>
      <span role="status" className="sr-only">
        {isSaved && `${name} saved`}
      </span>
      <span data-after={field} tabIndex={-1} className="[outline:none]" />
      {(count !== null || !isOpen) && (
        <Sign count={count} isSaved={isSaved} name={name.toLowerCase()} />
      )}
    </div>
  );
}

// `--title-room` and `--lead-room` are what a narrow layout leaves for the sign beside the text. The
// size is said twice: `phone/base.css` sets every field's to 16 px, and this one would shrink under
// the cursor.
const TITLE =
  "py-[5px] pr-[var(--title-room,44px)] tracking-[-0.01em] [font:600_var(--title)/1.24_var(--font-heading)] text-[length:var(--title)]!";
const LEAD = "py-[5px] pr-[var(--lead-room,34px)] [font:400_var(--lead)/1.5_var(--font-body)]";

/** A listing's title and lead, which read as text and are written in place. */
export function Words({
  listing: { title, lead },
  wording,
}: {
  listing: ReviewListing;
  wording: Wording;
}) {
  return (
    <>
      <Word
        field="title"
        name="Title"
        text={title}
        wording={wording}
        font={TITLE}
        className="mb-[8px]"
      >
        <h2 className={`m-0 [text-wrap:pretty] ${TITLE}`}>
          {title === "" ? <Missing>Write a title</Missing> : <Joined text={title} />}
        </h2>
      </Word>
      <Word field="lead" name="Lead" text={lead} wording={wording} font={LEAD}>
        {/* The field says the same words. The title's are a heading too, to go to. */}
        <p aria-hidden={lead !== "" || undefined} className={`m-0 [text-wrap:pretty] ${LEAD}`}>
          {lead === "" ? <Missing>Write the lead</Missing> : <Joined text={lead} />}
        </p>
      </Word>
    </>
  );
}
