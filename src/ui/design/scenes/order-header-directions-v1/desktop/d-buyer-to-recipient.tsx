import { LATE_GIFT } from "../_fixtures";
import { JourneyChain, Title } from "../_headers";
import { DesktopPage } from "../_parts";

export const meta = { title: "D · Buyer to recipient · v1", viewport: "laptop", description: "The stages run from the buyer to the recipient, and the ship dates hang off Shipped." };

export default function Frame() {
  return <DesktopPage order={LATE_GIFT} head={<Title order={LATE_GIFT} />} chain={<JourneyChain order={LATE_GIFT} />} />;
}
