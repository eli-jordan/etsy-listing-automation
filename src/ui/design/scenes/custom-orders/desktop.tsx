import { Prototype } from "./_app";

export const meta = {
  title: "Custom designs · desktop",
  viewport: "laptop",
  description:
    "The whole custom-designs flow on a laptop, clickable in this one frame: Custom orders, each order (prototype strip switches status), the Etsy extension, Listings and the custom listing setup.",
};

export default function Frame() {
  return <Prototype device="desktop" />;
}
