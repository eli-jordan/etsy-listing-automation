import { BoundingBoxIcon } from "@phosphor-icons/react/dist/csr/BoundingBox";
import { Switch } from "./ui/Switch";

export function BoxToggle({
  checked,
  onChange,
  label = "Show design box",
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: string;
}) {
  return (
    <div className="box-toggle" title={label}>
      <BoundingBoxIcon aria-hidden="true" />
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}
