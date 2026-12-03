import { KITTL_LOW, T3_NONE } from "./_fixtures";
import { Tabs } from "./_V3";

export const meta = {
  title: "V3 Tabs · Orders · v1",
  viewport: "monitor",
  description: "Direction 3, Orders tab: the policy fields beside a picture of how an order goes and what revisions cost. The Design agent tab carries a warning.",
};

export default function Frame() {
  return <Tabs tab="orders" t3={T3_NONE} kittl={KITTL_LOW} />;
}
