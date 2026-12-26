import { at, REVIEWED } from "./_fixtures";
import { PhoneReview } from "./_Phone";

export const meta = {
  title: "On a phone · v13",
  viewport: "mobile",
  description: "Round 13. First image, title, lead and setup on one screen; one tap brings every other image, then the button offers Approve.",
};

const START = { at: at("after-rain"), approved: REVIEWED };

export default function Frame() {
  return <PhoneReview start={START} />;
}
