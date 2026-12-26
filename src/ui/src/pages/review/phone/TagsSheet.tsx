import { useRef } from "react";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import { TagList } from "../parts/TagList";
import { countOf } from "../reviewRules";
import { useTagField } from "../useTagField";
import { SHEET } from "./look";

/** A listing's tags over the lower part of a phone. Closing it adds what stands in the field. Done
 * and a press beside it say once why Etsy won't take that. It is there still when the sheet opens
 * again, which is why the sheet is hidden and not gone. */
export function TagsSheet({
  tags,
  open,
  onChange,
  onClose,
}: {
  tags: readonly string[];
  open: boolean;
  onChange: (tags: string[]) => void;
  onClose: () => void;
}) {
  const field = useTagField(tags, onChange);
  const told = useRef("");
  const close = () => {
    field.add();
    onClose();
  };
  const done = () => {
    const isAdded = field.add();
    const left = field.ref.current?.value ?? "";
    if (isAdded || told.current === left) onClose();
    else told.current = left;
  };
  return (
    <PhoneSheet open={open} title={countOf(tags)} onClose={close} onDone={done} className={SHEET}>
      <TagList tags={tags} field={field} onChange={onChange} on="thumb" />
    </PhoneSheet>
  );
}
