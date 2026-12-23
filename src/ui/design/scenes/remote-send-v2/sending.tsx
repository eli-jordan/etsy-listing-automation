import { DirectionA } from "./_A";

export const meta = {
  title: "Waiting for the computer · v2",
  viewport: "mobile",
  description: "Approved: the glass bar says it's waiting for the computer, with Cancel send until it picks the message up, and Close.",
};

export default function Frame() {
  return <DirectionA state="sending" />;
}
