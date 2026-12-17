import { LATE_GIFT } from "../_fixtures";
import { ListHeader } from "../_headers";
import { DesktopPage } from "../_parts";

export const meta = { title: "A · Like the list · v1", viewport: "laptop", description: "The list's two blocks of names and dates, beside the order number. The smallest change." };

export default function Frame() {
  return <DesktopPage order={LATE_GIFT} head={<ListHeader order={LATE_GIFT} />} />;
}
