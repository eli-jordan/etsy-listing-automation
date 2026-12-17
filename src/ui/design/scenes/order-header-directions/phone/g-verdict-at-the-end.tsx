import { LATE_GIFT } from "../_fixtures";
import { VerdictHeader } from "../_headers";
import { PhonePage } from "../_parts";

export const meta = { title: "G · Verdict at the end · phone", viewport: "mobile", description: "The same header on a phone, under the order's picture." };

export default function Frame() {
  return <PhonePage order={LATE_GIFT} head={<VerdictHeader order={LATE_GIFT} phone />} />;
}
