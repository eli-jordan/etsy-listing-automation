import { KITTL_LOW, T3_GAPS } from "./_fixtures";
import { EverydayFirst } from "./_V1";

export const meta = {
  title: "V1 Everyday first · design agent open · v1",
  viewport: "monitor",
  description: "Direction 1 with the design agent and print files unfolded (Fix it lands here): T3 project with Set up, providers, Kittl reserve meter, run limits.",
};

export default function Frame() {
  return <EverydayFirst t3={T3_GAPS} kittl={KITTL_LOW} advanced scrollTo="v1-advanced" />;
}
