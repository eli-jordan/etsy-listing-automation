import { LATE_GIFT } from "../_fixtures";
import { CardsHeader } from "../_headers";
import { PhonePage } from "../_parts";

export const meta = { title: "F · People and dates · phone", viewport: "mobile", description: "The same header on a phone, under the order's picture." };

export default function Frame() {
  return <PhonePage order={LATE_GIFT} head={<CardsHeader order={LATE_GIFT} phone />} />;
}
