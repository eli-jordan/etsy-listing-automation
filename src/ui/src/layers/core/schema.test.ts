import { expect, test } from "vitest";
import packaged from "../../../../etsy_listings/core/layers/layers-schema.json?raw";
import { layerSchema } from "./schema";

test("the packaged layer schema matches the TypeScript model", () => {
  expect(JSON.parse(packaged)).toEqual(layerSchema());
  expect(layerSchema().elements.text).toMatchObject({
    opacity: { kind: "number", default: 1, factor: 100 },
    fontFamily: { kind: "font", default: "Montserrat" },
  });
});
