import { Segmented } from "./ui/Segmented";

export type View = "calibrate" | "preview";

const VIEWS = [
  { value: "calibrate", label: "Calibrate" },
  { value: "preview", label: "Preview" },
] as const;

export function ViewTabs({ value, onChange }: { value: View; onChange: (view: View) => void }) {
  return <Segmented tabs label="View" value={value} options={VIEWS} onChange={onChange} />;
}
