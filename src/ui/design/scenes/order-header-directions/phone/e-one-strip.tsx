import { LATE_GIFT } from "../_fixtures";
import { StripHeader } from "../_headers";
import { PhonePage } from "../_parts";

export const meta = { title: "E · One strip · phone", viewport: "mobile", description: "The same header on a phone, under the order's picture." };

export default function Frame() {
  return <PhonePage order={LATE_GIFT} head={<StripHeader order={LATE_GIFT} phone />} />;
}
