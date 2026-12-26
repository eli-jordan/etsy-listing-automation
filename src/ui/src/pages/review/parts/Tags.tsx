import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import { useCover } from "../useCover";
import { useTagField } from "../useTagField";
import { TagList } from "./TagList";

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
  const field = useTagField(tags, onChange);
  useCover(panel, onClose);
  useEffect(() => field.ref.current?.focus({ preventScroll: true }), [field.ref]);

  const pressed = useEffectEvent((event: MouseEvent) => {
    if (event.target instanceof Node && frame.current?.contains(event.target)) return;
    if (field.add()) onClose();
  });
  useEffect(() => {
    const listen = (event: MouseEvent) => pressed(event);
    // Before the field loses the cursor, which adds what is in it as well.
    document.addEventListener("mousedown", listen, true);
    return () => document.removeEventListener("mousedown", listen, true);
  }, []);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Tags"
      tabIndex={-1}
      className={`text-text [outline:none] ${className}`}
    >
      <TagList tags={tags} field={field} onChange={onChange} on="pointer" />
    </div>
  );
}
