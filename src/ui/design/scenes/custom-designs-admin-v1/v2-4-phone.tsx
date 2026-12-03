import { KITTL_LOW, T3_GAPS } from "./_fixtures";
import { HealthFirst } from "./_V2";

export const meta = {
  title: "V2 Health first · phone · v1",
  viewport: "mobile",
  description: "Direction 2 on a phone, needing attention: the health strip as a two-by-two grid over the buyer-facing settings.",
};

export default function Frame() {
  return <HealthFirst t3={T3_GAPS} kittl={KITTL_LOW} />;
}
