import { KITTL_LOW, T3_GAPS } from "./_fixtures";
import { HealthFirst } from "./_V2";

export const meta = {
  title: "V2 Health first · needs attention · v1",
  viewport: "monitor",
  description: "Direction 2 when the T3 project needs setting up and Kittl is under the reserve: the strip turns red and amber, Set up sits in the agent card, Kie moves first.",
};

export default function Frame() {
  return <HealthFirst t3={T3_GAPS} kittl={KITTL_LOW} />;
}
