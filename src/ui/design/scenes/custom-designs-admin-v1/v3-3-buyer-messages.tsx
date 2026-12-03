import { KITTL_OK, T3_READY } from "./_fixtures";
import { Tabs } from "./_V3";

export const meta = {
  title: "V3 Tabs · Buyer messages, editing · v1",
  viewport: "monitor",
  description: "Direction 3, Buyer messages tab: the seven messages as numbered steps on the left, Proof open in Edit with its live preview.",
};

export default function Frame() {
  return <Tabs tab="messages" t3={T3_READY} kittl={KITTL_OK} selected="proof" mode="edit" />;
}
