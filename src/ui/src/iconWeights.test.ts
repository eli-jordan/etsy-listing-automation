import { describe, expect, it } from "vitest";
import { drawnWeights, refusal } from "../iconWeights";

const drawn = (props: string) => `import { jsx } from "react/jsx-runtime"; jsx(PinIcon, ${props});`;

describe("an icon's weights", () => {
  it("are the ones the app draws, as Phosphor wrote them", () => {
    const six = ["bold", "duotone", "fill", "light", "regular", "thin"]
      .map((weight) => `["${weight}", draw("${weight}'s path")]`)
      .join(",\n");
    expect(drawnWeights(`const e = new Map([${six}]); export { e as default };`, "Pin")).toBe(
      `const e = new Map([["bold", draw("bold's path")],["fill", draw("fill's path")],` +
        `["regular", draw("regular's path")]]); export { e as default };`,
    );
  });

  it("stop the build when Phosphor writes them another way", () => {
    expect(() => drawnWeights("export default {};", "Pin")).toThrow("Pin doesn't hold its weights");
  });
});

describe("a module that draws an icon", () => {
  it.each([
    ["no weight", "{}"],
    ["a weight the build keeps", '{ weight: "fill" }'],
    ["one of two, chosen as the page runs", '{ weight: on ? "fill" : "regular" }'],
  ])("passes with %s", (_, props) => expect(refusal(drawn(props))).toBeNull());

  it.each([
    ["alone", '{ weight: "thin" }'],
    ["as one of two", '{ weight: on ? "fill" : "thin" }'],
    ["in props spread into it", '{ ...{ weight: "thin" } }'],
  ])("is refused by the weight's name when it is left out: %s", (_, props) =>
    expect(refusal(drawn(props))).toContain('the icon weight "thin"'),
  );

  it("is refused when the weight can't be read", () =>
    expect(refusal(drawn("{ weight: chosen }"))).toContain("write an icon's weight out"));

  it("may have a weight that isn't an icon's", () =>
    expect(refusal("const font = { weight: fontWeight }; load({ weight: 400 });")).toBeNull());
});
