import { KITTL_LOW, T3_GAPS } from "./_fixtures";
import { EverydayFirst } from "./_V1";

export const meta = {
  title: "V1 Everyday first · phone · v1",
  viewport: "mobile",
  description: "Direction 1 on a phone, needing setup: the notice, then the order policy as stacked rows.",
};

export default function Frame() {
  return <EverydayFirst t3={T3_GAPS} kittl={KITTL_LOW} />;
}
