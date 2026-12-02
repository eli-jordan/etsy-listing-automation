import "../../../src/phone/index.css";
import { Prototype } from "./_app";

export const meta = {
  title: "Custom designs · phone landscape",
  viewport: "phone-landscape",
  description:
    "The custom-designs flow on a phone on its side (844 × 390), clickable in this one frame, with the app's landscape phone styles.",
};

export default function Frame() {
  return <Prototype device="landscape" />;
}
