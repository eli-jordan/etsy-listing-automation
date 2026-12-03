import { KITTL_OK, T3_READY } from "./_fixtures";
import { EverydayFirst } from "./_V1";

export const meta = {
  title: "V1 Everyday first · healthy · v1",
  viewport: "monitor",
  description: "Direction 1: order policy on top, design agent and print files folded to one line of facts, buyer messages listed with a filled sample.",
};

export default function Frame() {
  return <EverydayFirst t3={T3_READY} kittl={KITTL_OK} />;
}
