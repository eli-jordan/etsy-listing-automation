import { LATE_GIFT } from "../_fixtures";
import { SidesHeader } from "../_headers";
import { DesktopPage } from "../_parts";

export const meta = { title: "B · Two sides · v1", viewport: "laptop", description: "Etsy's side facing Printify's, each with its person and its date, and how late between them." };

export default function Frame() {
  return <DesktopPage order={LATE_GIFT} head={<SidesHeader order={LATE_GIFT} />} />;
}
