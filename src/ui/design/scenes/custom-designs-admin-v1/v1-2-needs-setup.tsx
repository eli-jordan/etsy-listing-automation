import { KITTL_LOW, T3_GAPS } from "./_fixtures";
import { EverydayFirst } from "./_V1";

export const meta = {
  title: "V1 Everyday first · needs setup · v1",
  viewport: "monitor",
  description: "Direction 1 when the T3 project needs setting up and Kittl is under the reserve: a notice at the top, warnings in the folded line.",
};

export default function Frame() {
  return <EverydayFirst t3={T3_GAPS} kittl={KITTL_LOW} />;
}
