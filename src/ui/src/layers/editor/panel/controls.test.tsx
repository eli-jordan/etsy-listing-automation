import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { NumberField, Section } from "./controls";

it("ignores invalid remembered sections and lets the seller collapse a section", async () => {
  const user = userEvent.setup();
  localStorage.setItem("image-editor-sections", "null");
  render(
    <Section title="Settings">
      <p>Content</p>
    </Section>,
  );
  await user.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.queryByText("Content")).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("image-editor-sections") ?? "{}")).toEqual({
    Settings: false,
  });
});

it("keeps incomplete numbers local and never saves non-finite values", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<NumberField label="Width" value={100} onChange={change} />);
  const input = screen.getByRole("textbox", { name: "Width" });
  await user.clear(input);
  await user.type(input, "Infinity");
  expect(change).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(input).toHaveValue("100");
});
