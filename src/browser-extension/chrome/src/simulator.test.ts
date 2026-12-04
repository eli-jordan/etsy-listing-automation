import { describe, expect, it } from "vitest";
import { isSimulatorPage, simulatorApp } from "./simulator";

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
