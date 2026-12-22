import { DesktopOrder } from "./_desktop";

export const meta = {
  title: "Desktop · v3",
  viewport: "laptop",
  description: "The desktop order page: the shipped note waits at the end of the timeline column, and Send has the extension send it from a background tab.",
};

export default function Frame() {
  return <DesktopOrder />;
}
