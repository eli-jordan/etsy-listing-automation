import { describe, expect, it } from "vitest";
import { isSimulatorPage, ownSimulator, recentSimulator, simulatorApp } from "./simulator";

describe("simulatorApp", () => {
  it("is the page's own origin on this computer", () => {
    expect(simulatorApp("http://localhost:8100/messages/9000000001")).toBe("http://localhost:8100");
    expect(simulatorApp("http://127.0.0.1:8100/your/orders/sold?order_id=1")).toBe("http://127.0.0.1:8100");
  });

  it("is nothing on Etsy, elsewhere, or with no page", () => {
    expect(simulatorApp("https://www.etsy.com/messages/1")).toBeNull();
    expect(simulatorApp("https://localhost:8100/messages")).toBeNull();
    expect(simulatorApp("http://example.com/messages")).toBeNull();
    expect(simulatorApp(undefined)).toBeNull();
    expect(simulatorApp("not a url")).toBeNull();
  });
});

describe("isSimulatorPage", () => {
  it("needs the simulator's meta tag", () => {
    const doc = document.implementation.createHTMLDocument("x");
    expect(isSimulatorPage(doc)).toBe(false);
    const meta = doc.createElement("meta");
    meta.name = "studio-assist-simulator";
    doc.head.append(meta);
    expect(isSimulatorPage(doc)).toBe(true);
  });
});

describe("recentSimulator", () => {
  const HOUR = 3_600_000;
  const seen = { origin: "http://localhost:8100", at: 10 * HOUR };

  it("is a simulator whose page was open in the last twelve hours, unless it is the seller's app", () => {
    expect(recentSimulator(seen, 21 * HOUR, "http://localhost:8000")).toBe("http://localhost:8100");
    expect(recentSimulator(seen, 23 * HOUR, "http://localhost:8000")).toBeNull();
    expect(recentSimulator(seen, 11 * HOUR, "http://localhost:8100")).toBeNull();
    expect(recentSimulator(null, 11 * HOUR, "http://localhost:8000")).toBeNull();
  });
});

describe("ownSimulator", () => {
  const app = (simulator: boolean) => ({ version: async () => ({ version: "b1", simulator }) });

  it("is the seller's app itself when that app says it is a simulator", async () => {
    expect(await ownSimulator(app(true), "http://localhost:8100/")).toBe("http://localhost:8100");
    expect(await ownSimulator(app(false), "http://localhost:8000")).toBeNull();
  });

  it("never takes an app that didn't answer for the real shop's", async () => {
    const down = { version: () => Promise.reject(new TypeError("Failed to fetch")) };

    await expect(ownSimulator(down, "http://localhost:8100")).rejects.toThrow("Failed to fetch");
  });
});
