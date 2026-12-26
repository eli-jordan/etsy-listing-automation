import { at, REVIEWED } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone, a price that differs · v4",
  viewport: "mobile",
  description: "Round 4. Two named prices stand where the button was, so nothing has to be found by scrolling.",
};

const START = { at: at("sourdough-era"), approved: REVIEWED };

export default function Frame() {
  return <PhoneReview start={START} />;
}
