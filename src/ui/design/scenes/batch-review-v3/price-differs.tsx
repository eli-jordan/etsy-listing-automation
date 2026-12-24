import { at, REVIEWED } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "A price that differs · v3",
  viewport: "laptop",
  description: "Round 3. The odd price turns amber in the setup line; one question with two answers sits beside the button.",
};

const START = { at: at("sourdough-era"), approved: REVIEWED };

export default function Frame() {
  return <Sheet start={START} />;
}
