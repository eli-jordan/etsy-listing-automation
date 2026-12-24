import { at, REVIEWED } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "A price that differs · v14",
  viewport: "laptop",
  description: "Round 14. The odd price turns amber in the setup line; two named prices stand where the button was until one is picked.",
};

const START = { at: at("sourdough-era"), approved: REVIEWED };

export default function Frame() {
  return <Sheet start={START} />;
}
