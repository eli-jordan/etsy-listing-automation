import { expect, it } from "vitest";
import { words } from "./words";

it("reads a slug as capitalised words", () => {
  expect(words("chalky-mint_tee  01")).toBe("Chalky Mint Tee 01");
});
