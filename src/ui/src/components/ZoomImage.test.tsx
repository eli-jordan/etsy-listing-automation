import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ZoomImage } from "./ZoomImage";

describe("ZoomImage", () => {
  it("opens the full-size file in the lightbox, and closes on Escape", async () => {
    render(
      <ZoomImage full="/photo.jpg/file" label="the buyer's photo">
        <img src="/photo.jpg/thumbnail" alt="The buyer's photo" />
      </ZoomImage>,
    );

    await userEvent.click(screen.getByRole("button", { name: "View the buyer's photo full size" }));

    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("img")?.getAttribute("src")).toBe("/photo.jpg/file");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
