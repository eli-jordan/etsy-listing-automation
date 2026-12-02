import { Prototype } from "../custom-orders/_app";

export const meta = {
  title: "Etsy extension",
  viewport: "laptop",
  description:
    "The Studio assist extension on Etsy in Chrome, clickable in this one frame: proof ready → Insert proof → Send, Marco's captured reply, the toolbar popup, and Open order in app.",
};

export default function Frame() {
  return <Prototype device="desktop" start="etsy-extension/proof-ready" />;
}
