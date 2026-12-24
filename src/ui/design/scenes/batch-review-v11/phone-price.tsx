import { at, REVIEWED } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone, a price that differs · v11",
  viewport: "mobile",
  description: "Round 11. The other images come first, then two named prices stand where the button was.",
};

const START = { at: at("sourdough-era"), approved: REVIEWED };

export default function Frame() {
  return <PhoneReview start={START} />;
}
