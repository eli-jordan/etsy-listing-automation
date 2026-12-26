import { at, REVIEWED } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone, a price that differs · v3",
  viewport: "mobile",
  description: "Round 3. The price question sits on top of the button, so nothing has to be found by scrolling.",
};

const START = { at: at("sourdough-era"), approved: REVIEWED };

export default function Frame() {
  return <PhoneReview start={START} />;
}
