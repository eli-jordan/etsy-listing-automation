import { KITTL_LOW, T3_NONE } from "./_fixtures";
import { Tabs } from "./_V3";

export const meta = {
  title: "V3 Tabs · Design agent, no T3 project · v1",
  viewport: "monitor",
  description: "Direction 3, Design agent tab before a T3 project is chosen: the project picker open on what t3 lists, and Kittl under the reserve.",
};

export default function Frame() {
  return <Tabs tab="agent" t3={T3_NONE} kittl={KITTL_LOW} pickerOpen />;
}
