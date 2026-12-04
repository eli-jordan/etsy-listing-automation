import { describe, expect, it } from "vitest";
import { dayLabel, statusLabel, statusTone, timeLabel } from "./format";

describe("Etsy's date and time labels", () => {
  const now = new Date(2026, 11, 4, 15, 0);

  it("reads Today, Yesterday, then the weekday and date", () => {
    expect(dayLabel(new Date(2026, 11, 4, 9, 0).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 3, 23, 0).toISOString(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 11, 1, 9, 0).toISOString(), now)).toBe("Tue, Dec 1");
  });

  it("prints the time as Etsy does", () => {
    expect(timeLabel(new Date(2026, 11, 4, 9, 48).toISOString())).toBe("9:48 AM");
  });
});

describe("order statuses", () => {
  it("read as words, toned by who they wait on", () => {
    expect(statusLabel("changes_requested")).toBe("Changes requested");
    expect(statusTone("proof_ready")).toBe("needs");
    expect(statusTone("on_hold_in_printify")).toBe("done");
    expect(statusTone("needs_photo")).toBe("off");
    expect(statusTone("proof_sent")).toBe("waiting");
    expect(statusTone(undefined)).toBe("waiting");
  });
});
