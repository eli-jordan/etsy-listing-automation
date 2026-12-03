import { KITTL_OK, T3_READY } from "./_fixtures";
import { HealthFirst } from "./_V2";

export const meta = {
  title: "V2 Health first · healthy · v1",
  viewport: "monitor",
  description: "Direction 2: a health strip (T3, Kittl, Kie, print files), then buyer-facing settings left and the design agent's machinery right.",
};

export default function Frame() {
  return <HealthFirst t3={T3_READY} kittl={KITTL_OK} />;
}
