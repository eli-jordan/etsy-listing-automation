import { LATE_GIFT } from "../_fixtures";
import { StripHeader } from "../_headers";
import { DesktopPage } from "../_parts";

export const meta = { title: "E · One strip", viewport: "laptop", description: "One panel of four facts, every label over its value, so the eye reads straight across." };

export default function Frame() {
  return <DesktopPage order={LATE_GIFT} head={<StripHeader order={LATE_GIFT} />} />;
}
