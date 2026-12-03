import { KITTL_OK, T3_READY } from "./_fixtures";
import { Tabs } from "./_V3";

export const meta = {
  title: "V3 Tabs · phone, a message · v1",
  viewport: "mobile",
  description: "Direction 3 on a phone: the tabs as a scrolling row, the Reminder message previewed with a sample order, Edit beside it.",
};

export default function Frame() {
  return <Tabs tab="messages" t3={T3_READY} kittl={KITTL_OK} selected="reminder" mode="preview" />;
}
