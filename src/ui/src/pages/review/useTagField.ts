import { type RefObject, useRef, useState } from "react";
import { addTags } from "./reviewRules";

export interface TagField {
  ref: RefObject<HTMLInputElement | null>;
  /** Why what stands in it wasn't added. */
  why: string | null;
  onTyping: () => void;
  /** Adds what is in it. Answers whether nothing is left there. */
  add: () => boolean;
}

/** The field a listing's tags are added in, several at once with commas. */
export function useTagField(tags: readonly string[], onChange: (tags: string[]) => void): TagField {
  const ref = useRef<HTMLInputElement>(null);
  const [why, setWhy] = useState<string | null>(null);
  return {
    ref,
    why,
    onTyping: () => setWhy(null),
    add: () => {
      if (!ref.current) return true;
      const added = addTags(tags, ref.current.value);
      ref.current.value = added.left;
      setWhy(added.why);
      if (added.tags.length > tags.length) onChange(added.tags);
      return added.why === null;
    },
  };
}
