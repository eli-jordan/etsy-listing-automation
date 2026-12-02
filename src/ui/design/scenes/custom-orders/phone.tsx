import "../../../src/phone/index.css";
import { Prototype } from "./_app";

export const meta = {
  title: "Custom designs · phone",
  viewport: "mobile",
  description:
    "The custom-designs flow on a phone held upright, clickable in this one frame: Custom orders, an order, Listings and the custom listing setup.",
};

export default function Frame() {
  return <Prototype device="phone" />;
}
