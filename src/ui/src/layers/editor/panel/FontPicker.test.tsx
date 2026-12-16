import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { fakeApi } from "../../../test/api";
import { FontPicker } from "./FontPicker";

it("searches fonts, picks with the keyboard and returns focus without closing the editor", async () => {
  const user = userEvent.setup();
  fakeApi().on("GET", "/api/fonts/catalogue", () => [
    { f: "Abel", c: "sans-serif", p: 1, w: [400] },
    { f: "Caveat", c: "handwriting", p: 2, w: [400, 700] },
  ]);
  const picked = vi.fn();
  render(<FontPicker label="Font" value="Montserrat" onChange={picked} />);
  const trigger = screen.getByRole("button", { name: "Font: Montserrat" });
  await user.click(trigger);
  const popup = screen.getByRole("dialog", { name: "Choose font" });
  expect(popup).toHaveStyle({ position: "fixed" });
  const search = screen.getByRole("searchbox", { name: "Search fonts" });
  expect(search).toHaveFocus();
  expect(await within(popup).findByRole("button", { name: "Caveat" })).toBeVisible();
  expect(within(popup).getAllByRole("button")[0]).toHaveAccessibleName("Caveat");
  await user.type(search, "abel");
  expect(within(popup).queryByRole("button", { name: "Caveat" })).not.toBeInTheDocument();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(picked).toHaveBeenCalledWith("Abel");
  expect(trigger).toHaveFocus();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(trigger);
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
});

it("dismisses when the panel scrolls but keeps the font list's own scrolling", async () => {
  const user = userEvent.setup();
  fakeApi().on("GET", "/api/fonts/catalogue", () => []);
  render(
    <section aria-label="Panel">
      <FontPicker label="Font" value="Caveat" onChange={() => {}} />
    </section>,
  );
  await user.click(screen.getByRole("button", { name: "Font: Caveat" }));
  fireEvent.scroll(screen.getByRole("dialog", { name: "Choose font" }));
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.scroll(screen.getByRole("region", { name: "Panel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
