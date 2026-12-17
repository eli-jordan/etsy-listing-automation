import { LATE_GIFT } from "../_fixtures";
import { SidesHeader } from "../_headers";
import { PhonePage } from "../_parts";

export const meta = { title: "B · Two sides · phone · v1", viewport: "mobile", description: "The same header on a phone, under the order's picture." };

export default function Frame() {
  return <PhonePage order={LATE_GIFT} head={<SidesHeader order={LATE_GIFT} phone />} />;
}
