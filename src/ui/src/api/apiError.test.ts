import { describe, expect, it } from "vitest";
import { fakeApi } from "../test/api";
import { ApiError, client, dataOf } from "./client";

/* `client`'s one error path, through the fake server (jsdom: a relative URL needs a page). */

describe("the one error path", () => {
  const listOrders = () => dataOf(client.GET("/api/orders"));

  it("answers the data of a success", async () => {
    fakeApi().on("GET", "/api/orders", () => ({ orders: [] }));

    await expect(listOrders()).resolves.toEqual({ orders: [] });
  });

  it("throws the server's sentence, status and field errors", async () => {
    const body = { detail: "Check the fields", field_errors: { currency: "Not a currency", n: 1 } };
    fakeApi().on("GET", "/api/orders", () => Response.json(body, { status: 422 }));

    const failure = await listOrders().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({
      message: "Check the fields",
      status: 422,
      fieldErrors: { currency: "Not a currency" },
    });
  });

  it.each([
    ["a validation list", Response.json({ detail: [{ msg: "bad" }] }, { status: 422 })],
    ["a body that isn't JSON", new Response("Internal Server Error", { status: 500 })],
  ])("says the status when the server sent %s", async (_, response) => {
    fakeApi().on("GET", "/api/orders", () => response);

    await expect(listOrders()).rejects.toThrow(
      `The server could not do that (${response.status}).`,
    );
  });

  it("throws status 0 when the server can't be reached, and leaves an abort as it is", async () => {
    const server = fakeApi().on("GET", "/api/orders", () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(listOrders()).rejects.toEqual(new ApiError(0, "The server could not be reached."));

    server.on("GET", "/api/orders", () => {
      throw new DOMException("stopped", "AbortError");
    });
    await expect(listOrders()).rejects.toHaveProperty("name", "AbortError");
  });

  it("refuses a success without a body", async () => {
    fakeApi().on("GET", "/api/orders", () => new Response(null, { status: 204 }));

    await expect(listOrders()).rejects.toThrow("The server answered without a body.");
  });
});
