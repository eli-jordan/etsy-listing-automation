import { LATE_GIFT } from "../_fixtures";
import { CardsHeader } from "../_headers";
import { DesktopPage } from "../_parts";

export const meta = { title: "F · People and dates", viewport: "laptop", description: "Two cards: who it is between, and when it ships." };

export default function Frame() {
  return <DesktopPage order={LATE_GIFT} head={<CardsHeader order={LATE_GIFT} />} />;
}
