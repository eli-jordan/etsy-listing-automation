import { at, REVIEWED } from "./_fixtures";
import { Review } from "./_Review";

export const meta = {
  title: "A price that differs · v2",
  viewport: "laptop",
  description: "Round 2. One listing is priced differently: pick a price, then approve.",
};

const START = { at: at("sourdough-era"), approved: REVIEWED };

export default function Frame() {
  return <Review layout="queue" start={START} />;
}
