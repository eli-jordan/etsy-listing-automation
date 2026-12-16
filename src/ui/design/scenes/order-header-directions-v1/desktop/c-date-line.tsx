import { LATE_GIFT } from "../_fixtures";
import { LineHeader } from "../_headers";
import { DesktopPage } from "../_parts";

export const meta = { title: "C · Date line · v1", viewport: "laptop", description: "Both ship dates on one line of days, so the gap is something you see." };

export default function Frame() {
  return <DesktopPage order={LATE_GIFT} head={<LineHeader order={LATE_GIFT} />} />;
}
