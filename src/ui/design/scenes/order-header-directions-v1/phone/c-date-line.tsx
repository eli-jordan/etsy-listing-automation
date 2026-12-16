import { LATE_GIFT } from "../_fixtures";
import { LineHeader } from "../_headers";
import { PhonePage } from "../_parts";

export const meta = { title: "C · Date line · phone · v1", viewport: "mobile", description: "The same header on a phone, under the order's picture." };

export default function Frame() {
  return <PhonePage order={LATE_GIFT} head={<LineHeader order={LATE_GIFT} phone />} />;
}
