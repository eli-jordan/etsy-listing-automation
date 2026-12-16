import { LATE_GIFT } from "../_fixtures";
import { JourneyChain, Title } from "../_headers";
import { PhonePage } from "../_parts";

export const meta = { title: "D · Buyer to recipient · phone · v1", viewport: "mobile", description: "The same header on a phone, under the order's picture." };

export default function Frame() {
  return <PhonePage order={LATE_GIFT} head={<Title order={LATE_GIFT} phone />} chain={<JourneyChain order={LATE_GIFT} phone />} />;
}
