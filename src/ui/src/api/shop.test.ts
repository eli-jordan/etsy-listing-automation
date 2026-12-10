import { describe, expect, it } from "vitest";
import { getShop, saveShop } from "./shop";
import { fakeApi, refusal } from "../test/api";

describe("shop api", () => {
  it("reads the shop and fails loudly with the server's sentence", async () => {
    const server = fakeApi().on("GET", "/api/admin/shop", () => ({ revision: "r1" }));
    await expect(getShop()).resolves.toEqual({ revision: "r1" });

    server.on("GET", "/api/admin/shop", () => refusal(422, "shop.yaml: unknown key"));
    await expect(getShop()).rejects.toThrow("shop.yaml: unknown key");
  });

  it("sends the revision with only the changed keys", async () => {
    const { taken } = fakeApi().on("PATCH", "/api/admin/shop", () => ({ revision: "r2" }));

    await expect(saveShop("r1", { renewal: "auto" })).resolves.toEqual({
      kind: "saved",
      shop: { revision: "r2" },
    });
    expect(taken[0]?.headers.get("if-match")).toBe("r1");
    expect(taken[0]?.body).toEqual({ renewal: "auto" });
  });

  it("tells a stale file, field errors and a failure apart by status", async () => {
    const server = fakeApi().on("PATCH", "/api/admin/shop", () => refusal(412, "changed"));
    await expect(saveShop("r1", {})).resolves.toEqual({ kind: "stale", message: "changed" });

    server.on("PATCH", "/api/admin/shop", () =>
      Response.json({ detail: "bad", field_errors: { renewal: "nope" } }, { status: 422 }),
    );
    await expect(saveShop("r1", {})).resolves.toEqual({
      kind: "refused",
      message: "bad",
      fieldErrors: { renewal: "nope" },
    });

    server.on("PATCH", "/api/admin/shop", () => refusal(500, "shop.yaml could not be written"));
    await expect(saveShop("r1", {})).rejects.toThrow("shop.yaml could not be written");
  });
});
