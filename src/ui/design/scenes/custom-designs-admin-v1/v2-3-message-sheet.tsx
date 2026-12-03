import { KITTL_OK, T3_READY } from "./_fixtures";
import { HealthFirst } from "./_V2";

export const meta = {
  title: "V2 Health first · message sheet · v1",
  viewport: "monitor",
  description: "Direction 2 with the Proof message open in a side sheet: text with placeholder chips beside the filled preview, Previous and Next through the seven.",
};

export default function Frame() {
  return <HealthFirst t3={T3_READY} kittl={KITTL_OK} editing="proof" />;
}
