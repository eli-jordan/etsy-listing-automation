import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { refusal } from "../../test/api";
import { fakeCalibrator } from "../../test/calibrator";
import { fakeListings } from "../../test/listings";
import { useShirtColours } from "./shirtColours";

/* A garment's colours: its profile's dyes first, its preview template's photo for the rest. */

const SAMPLED: Record<string, string> = { black: "#101010", sand: "#d8c8a8", ivory: "#f4f0e6" };

/** A garment with black, sand and ivory, previewed on `template`; the swatches it was asked. */
function garment({
  dyes = {},
  kind = "colour-matrix",
}: { dyes?: Record<string, string>; kind?: string } = {}): string[] {
  const asked: string[] = [];
  fakeListings().listGarmentProfiles.mockResolvedValue([
    {
      name: "comfort-colors-1717",
      sizes: ["S"],
      colors: { black: "dark", sand: "light", ivory: "light" },
      color_hex: dyes,
      preview_template: "flat-lay-01",
    },
  ] as never);
  const calibrator = fakeCalibrator();
  calibrator.listTemplates.mockResolvedValue([{ name: "flat-lay-01", kind }] as never);
  calibrator.getTemplateSwatch.mockImplementation(async (_name, colour) => {
    asked.push(colour);
    return SAMPLED[colour] ?? refusal(404, "no swatch");
  });
  return asked;
}

function render(colours: string[] = ["black", "sand"]) {
  return renderHook(() => useShirtColours("comfort-colors-1717", colours)).result;
}

describe("useShirtColours", () => {
  it("samples every colour from the preview template when the garment gives no dyes", async () => {
    garment();
    const result = render();

    await waitFor(() => expect(result.current.swatches).toEqual(SAMPLED));
    expect(result.current.template).toBe("flat-lay-01");
    expect(result.current.colourNames).toEqual(["black", "ivory", "sand"]);
    expect(result.current.tones).toEqual({ black: "dark", sand: "light", ivory: "light" });
  });

  it("swatches a colour in its dye, sampling only the colours without one", async () => {
    const asked = garment({ dyes: { sand: "#e1d0a6" } });
    const result = render();

    await waitFor(() =>
      expect(result.current.swatches).toEqual({
        black: "#101010",
        ivory: "#f4f0e6",
        sand: "#e1d0a6",
      }),
    );
    expect(asked.sort()).toEqual(["black", "ivory"]);
  });

  it("adds the listing's own colours to the garment's", async () => {
    garment();
    const result = render(["black", "teal"]);

    await waitFor(() => expect(result.current.profile).toBeDefined());
    expect(result.current.colourNames).toEqual(["black", "ivory", "sand", "teal"]);
  });

  it("samples nothing from a preview template that isn't a colour matrix, dyes still showing", async () => {
    const asked = garment({ kind: "multiple", dyes: { black: "#000000" } });
    const result = render();

    await waitFor(() => expect(result.current.swatches).toEqual({ black: "#000000" }));
    expect(result.current.template).toBeNull();
    expect(asked).toEqual([]);
  });

  it("says which list failed to load", async () => {
    fakeListings().listGarmentProfiles.mockResolvedValue(refusal(500, "boom") as never);
    const result = render();

    await waitFor(() => expect(result.current.failed).toBe("garment profiles"));
  });
});
