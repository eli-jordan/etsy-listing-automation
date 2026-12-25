import type { ReviewSetupLine } from "../../api/batches";

/** Before each part's name. */
export const LABEL = { garment: "Garment", description: "Description", pricing: "Price" } as const;

/** What a part's line says after its label. */
export const saysOf = ({ name, about, state }: ReviewSetupLine) =>
  [state === "kept" ? `${name} kept` : name, about].filter(Boolean).join(", ");

/** How many letters a whole setup line has. */
const lengthOf = (setup: readonly ReviewSetupLine[]) =>
  setup.map((line) => `${LABEL[line.part]} ${saysOf(line)}`).join("").length;

/** How wide the longest of the setup lines is: its letters, by the average one, and the signs and
 * the spaces between the parts. Measured, it would change when the font comes. */
export const widthOf = (setups: readonly (readonly ReviewSetupLine[])[]) =>
  `calc(${Math.max(0, ...setups.map(lengthOf))} * 0.47em + 100px)`;
