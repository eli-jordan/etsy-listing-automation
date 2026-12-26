import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { Chip } from "../../../components/ui/Chip";
import { ErrorText } from "../../../components/ui/ErrorText";
import { TAGS_MOST } from "../reviewRules";
import type { TagField } from "../useTagField";

const CHIP = "border-transparent! [background:var(--color-neutral-200)]!";
const LOOKS = {
  pointer: { row: "gap-[8px]", chip: "px-[13px]! py-[5px]!", field: "w-[150px] text-sm" },
  // The x takes a press from all round it.
  thumb: {
    row: "gap-[10px] [&_button]:relative [&_button]:p-[10px] [&_button]:after:absolute [&_button]:after:-inset-[7px] [&_button]:after:content-['']",
    chip: "min-h-[36px] py-0! pr-[4px]! pl-[14px]! text-md!",
    field: "min-h-[44px] w-[180px] text-base",
  },
};

/** A listing's tags, each with the way to take it out, and the field for another. */
export function TagList({
  tags,
  field,
  onChange,
  on,
}: {
  tags: readonly string[];
  field: TagField;
  onChange: (tags: string[]) => void;
  /** What it is pressed with. Under a thumb nothing is added as the field loses the cursor: a sheet
   * that grows then is no longer under the press that took it. */
  on: keyof typeof LOOKS;
}) {
  const list = useRef<HTMLUListElement>(null);
  const look = LOOKS[on];
  const { ref: input, why } = field;
  // The button that took a tag out goes with it: the next one gets its focus.
  const taken = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (taken.current === null) return;
    const left = list.current?.querySelectorAll<HTMLElement>("button") ?? [];
    const next = left[Math.min(taken.current, left.length - 1)] ?? input.current;
    next?.focus({ preventScroll: true });
    taken.current = null;
  }, [tags, input]);
  function take(at: number) {
    if (list.current?.querySelector("button:focus")) taken.current = at;
    onChange(tags.filter((_, place) => place !== at));
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    field.add();
  };
  return (
    <>
      <ul ref={list} className={`m-0 flex list-none flex-wrap items-center p-0 ${look.row}`}>
        {tags.map((tag, at) => (
          <li key={tag}>
            <Chip
              removeLabel={`Remove ${tag}`}
              onRemove={() => take(at)}
              className={`${CHIP} ${look.chip}`}
            >
              {tag}
            </Chip>
          </li>
        ))}
        {tags.length < TAGS_MOST && (
          <li>
            <input
              ref={input}
              aria-label="Add a tag"
              aria-invalid={why !== null || undefined}
              placeholder="Add a tag"
              enterKeyHint="done"
              onKeyDown={onKeyDown}
              onChange={field.onTyping}
              onBlur={on === "pointer" ? field.add : undefined}
              className={`rounded-pill border-0 px-[13px] py-[5px] text-text [background:var(--color-neutral-200)] [font-family:var(--font-body)] leading-[1.4] ${look.field}`}
            />
          </li>
        )}
      </ul>
      {why !== null && <ErrorText className="pt-[12px]">{why}</ErrorText>}
      {tags.length >= TAGS_MOST && (
        <p className="m-0 pt-[12px] text-sm text-ink-soft">
          {TAGS_MOST} of {TAGS_MOST}. Take one out to add another.
        </p>
      )}
    </>
  );
}
