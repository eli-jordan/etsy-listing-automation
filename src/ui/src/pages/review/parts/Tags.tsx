import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Chip } from "../../../components/ui/Chip";
import { ErrorText } from "../../../components/ui/ErrorText";
import { addTags, TAGS_MOST } from "../reviewRules";
import { useCover } from "../useCover";

/** A listing's tags, to take out or add to. It closes by Esc and by a press outside `frame`, which
 * holds what opened it too. What stands in its field is added on the way, but not by Esc. */
export function Tags({
  tags,
  frame,
  onChange,
  onClose,
  className,
}: {
  tags: readonly string[];
  frame: RefObject<HTMLElement | null>;
  onChange: (tags: string[]) => void;
  onClose: () => void;
  className: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [why, setWhy] = useState<string | null>(null);
  useCover(panel, onClose);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);

  /** Whether nothing is left in the field. */
  function add(): boolean {
    if (!field.current) return true;
    const added = addTags(tags, field.current.value);
    field.current.value = added.left;
    setWhy(added.why);
    if (added.tags.length > tags.length) onChange(added.tags);
    return added.why === null;
  }
  const pressed = useEffectEvent((event: MouseEvent) => {
    if (event.target instanceof Node && frame.current?.contains(event.target)) return;
    if (add()) onClose();
  });
  useEffect(() => {
    const listen = (event: MouseEvent) => pressed(event);
    // Before the field loses the cursor, which adds what is in it as well.
    document.addEventListener("mousedown", listen, true);
    return () => document.removeEventListener("mousedown", listen, true);
  }, []);

  // The button that took a tag out goes with it: the next one gets its focus.
  const taken = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (taken.current === null) return;
    const left = panel.current?.querySelectorAll<HTMLElement>("li button") ?? [];
    const next = left[Math.min(taken.current, left.length - 1)] ?? field.current ?? panel.current;
    next?.focus({ preventScroll: true });
    taken.current = null;
  }, [tags]);
  function take(at: number) {
    if (panel.current?.querySelector("li button:focus")) taken.current = at;
    onChange(tags.filter((_, place) => place !== at));
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    add();
  };
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Tags"
      tabIndex={-1}
      className={`text-text [outline:none] ${className}`}
    >
      <ul className="m-0 flex list-none flex-wrap items-center gap-[8px] p-0">
        {tags.map((tag, at) => (
          <li key={tag}>
            <Chip
              removeLabel={`Remove ${tag}`}
              onRemove={() => take(at)}
              className="border-transparent! px-[13px]! py-[5px]! [background:var(--color-neutral-200)]!"
            >
              {tag}
            </Chip>
          </li>
        ))}
        {tags.length < TAGS_MOST && (
          <li>
            <input
              ref={field}
              aria-label="Add a tag"
              aria-invalid={why !== null || undefined}
              placeholder="Add a tag"
              onKeyDown={onKeyDown}
              onChange={() => setWhy(null)}
              onBlur={add}
              className="w-[150px] rounded-pill border-0 px-[13px] py-[5px] text-text [background:var(--color-neutral-200)] [font:400_var(--text-sm)/1.4_var(--font-body)]"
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
    </div>
  );
}
