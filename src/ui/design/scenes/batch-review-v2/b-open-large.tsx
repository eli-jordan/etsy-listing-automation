import { at, REVIEWED } from "./_fixtures";
import { Review } from "./_Review";

export const meta = {
  title: "B · Batch along the top, image opens large · v2",
  viewport: "laptop",
  description: "Round 2. The batch runs along the top. Clicking an image opens it over the others.",
};

const START = { at: at("after-rain"), approved: REVIEWED };

export default function Frame() {
  return <Review layout="strip" start={START} />;
}
