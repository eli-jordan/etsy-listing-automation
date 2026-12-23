import { DirectionC } from "../_C";

export const meta = {
  title: "C · Messages · entry · v1",
  viewport: "mobile",
  description: "A new Messages tab mirroring the Etsy conversations the extension has read, with a chip where a message is ready or a reply is needed.",
};

export default function Frame() {
  return <DirectionC state="entry" />;
}
