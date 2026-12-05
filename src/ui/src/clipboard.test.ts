import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function secure(isSecure: boolean, writeText?: (text: string) => Promise<void>) {
  vi.stubGlobal("isSecureContext", isSecure);
  Object.defineProperty(navigator, "clipboard", {
    value: writeText ? { writeText } : undefined,
    configurable: true,
  });
}

function execCommand(result: boolean | Error) {
  const run = vi.fn(() => {
    if (result instanceof Error) throw result;
    return result;
  });
  Object.defineProperty(document, "execCommand", { value: run, configurable: true });
  return run;
}

describe("copyText", () => {
  it("uses the clipboard API on a secure page", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    secure(true, writeText);
    const fallback = execCommand(true);

    expect(await copyText("Hi Sam")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("Hi Sam");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("selects and copies on a plain-http page, leaving nothing behind", async () => {
    secure(false);
    const fallback = execCommand(true);

    expect(await copyText("Hi Sam")).toBe(true);
    expect(fallback).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("falls back when the clipboard API refuses, and says when nothing worked", async () => {
    secure(true, vi.fn().mockRejectedValue(new Error("denied")));
    execCommand(new Error("unsupported"));

    expect(await copyText("Hi Sam")).toBe(false);
  });
});
