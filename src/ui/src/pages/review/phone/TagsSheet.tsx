import { PhoneSheet } from "../../../phone/PhoneSheet";
import { TagList } from "../parts/TagList";
import { countOf } from "../reviewRules";
import { useTagField } from "../useTagField";
import { SHEET } from "./look";

/** A listing's tags over the lower part of a phone. Closing it adds what stands in the field. What
 * Etsy wouldn't take is there still when it opens again, which is why it is hidden and not gone. */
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
  const close = () => {
    field.add();
    onClose();
  };
  return (
    <PhoneSheet open={open} title={countOf(tags)} onClose={close} className={SHEET}>
      <TagList tags={tags} field={field} onChange={onChange} on="thumb" />
    </PhoneSheet>
  );
}
