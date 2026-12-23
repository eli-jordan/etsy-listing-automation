// Where a Printify button opens: Printify itself, or on a buyer simulator its stand-in, the order
// card on the buyer's conversation page, since the simulator's orders exist only there.
import { afterEach, describe, expect, it } from "vitest";
import { loadAppConfig } from "../../api/appConfig";
import { fakeApi, refusal } from "../../test/api";
import { nextUrl, printifyOrderLink } from "./nextPress";

const RECEIPT = 9000000001;
const PRINTIFY = "https://printify.com/app/store/123/orders/1?searchKey=123.4";
const approve = { label: "Approve in Printify", does: "printify" as const, url: PRINTIFY };

async function onSimulator() {
  fakeApi().on("GET", "/api/app-config", () => ({
    etsy_url: "http://localhost:8100",
    simulator: true,
    telemetry: false,
  }));
  await loadAppConfig();
}

afterEach(async () => {
  fakeApi().on("GET", "/api/app-config", () => refusal(500, "offline"));
  await loadAppConfig();
});

describe("a Printify button", () => {
  it("opens the order in Printify", () => {
    expect(printifyOrderLink(PRINTIFY, RECEIPT, false)).toEqual({ href: PRINTIFY, newTab: true });
    expect(nextUrl(approve, RECEIPT, [])).toBe(PRINTIFY);
  });

  it("opens the simulator's order card on a buyer simulator, on a phone too", async () => {
    await onSimulator();
    const card = `http://localhost:8100/messages/${RECEIPT}`;

    expect(printifyOrderLink(PRINTIFY, RECEIPT, true)).toEqual({ href: card, newTab: true });
    expect(nextUrl(approve, RECEIPT, [])).toBe(card);
  });
});
