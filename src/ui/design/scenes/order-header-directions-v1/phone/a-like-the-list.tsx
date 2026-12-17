import { LATE_GIFT } from "../_fixtures";
import { ListHeader } from "../_headers";
import { PhonePage } from "../_parts";

export const meta = { title: "A · Like the list · phone · v1", viewport: "mobile", description: "The same header on a phone, under the order's picture." };

export default function Frame() {
  return <PhonePage order={LATE_GIFT} head={<ListHeader order={LATE_GIFT} phone />} />;
}
