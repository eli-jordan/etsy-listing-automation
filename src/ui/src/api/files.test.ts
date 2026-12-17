import { expect, it } from "vitest";
import { fileUrl } from "./files";

it.each([
  ["a file as it is", fileUrl("staging", "s 1", "r/2"), "/api/files/staging/s%201/r%2F2"],
  [
    "a thumbnail",
    fileUrl("orders", 1, "photo/a b.png", { thumbnail: true }),
    "/api/files/orders/1/photo%2Fa%20b.png?thumbnail=1",
  ],
  [
    "a ref the browser would otherwise normalise",
    fileUrl("style-references", "pet", "./ref.png", { version: "2" }),
    "/api/files/style-references/pet/.%2Fref.png?v=2",
  ],
  [
    "an editor preview",
    fileUrl("common-media", "shop", "size-guide.png", { editor: true }),
    "/api/files/common-media/shop/size-guide.png?editor=1",
  ],
  ["an owner's default file", fileUrl("templates", "tee", ""), "/api/files/templates/tee/"],
])("addresses %s with the path as one escaped segment", (_, url, expected) => {
  expect(url).toBe(expected);
});
