import { LATE_GIFT } from "../_fixtures";
import { VerdictHeader } from "../_headers";
import { DesktopPage } from "../_parts";

export const meta = { title: "G · Verdict at the end", viewport: "laptop", description: "B's two sides with each side's facts kept together, and how late in a tinted part of its own." };

export default function Frame() {
  return <DesktopPage order={LATE_GIFT} head={<VerdictHeader order={LATE_GIFT} />} />;
}
