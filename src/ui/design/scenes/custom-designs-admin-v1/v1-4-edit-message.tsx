import { KITTL_OK, T3_READY } from "./_fixtures";
import { EverydayFirst } from "./_V1";

export const meta = {
  title: "V1 Everyday first · editing a message · v1",
  viewport: "monitor",
  description: "Direction 1 editing the Proof message in place: placeholder chips, the text, Reset to default, and the preview filled from a sample order.",
};

export default function Frame() {
  return <EverydayFirst t3={T3_READY} kittl={KITTL_OK} editing="proof" scrollTo="v1-messages-card" />;
}
