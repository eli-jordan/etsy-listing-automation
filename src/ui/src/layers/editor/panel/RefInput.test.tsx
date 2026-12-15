import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it } from "vitest";
import type { Context, Value } from "../../core/types";
import { Pictures } from "./pictures";
import { RefInput } from "./RefInput";

const context: Context = {
  listing: {
    name: "dog-shirt",
    questions: [{ id: "name", fills: "name", label: "Pet name", type: "text" }],
    samples: [{ id: "s1", label: "Pug", answers: { name: "Rocky" }, proofs: {} }],
  },
  image: { sample: { id: "s1", proof: "v1" } },
};

function Input({ initial = "Hi " }: { initial?: string }) {
  const [value, setValue] = useState<Value>(initial);
  return (
    <Pictures value={{ context, assets: {} }}>
      <RefInput label="Content" value={value} onChange={setValue} />
      <output aria-label="Stored content">{value}</output>
    </Pictures>
  );
}

it("filters on a typed brace and picks a labelled inline reference with the keyboard", async () => {
  const user = userEvent.setup();
  render(<Input />);
  const input = screen.getByRole("textbox", { name: "Content" });
  await user.click(input);
  window.getSelection()?.collapse(input.firstChild, 3);
  await user.keyboard("{{pet");
  expect(screen.getByRole("option", { name: /Pet name listing.sample.answer.name/ })).toBeVisible();
  await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");
  expect(screen.getByLabelText("Stored content")).toHaveTextContent(
    "Hi {listing.sample.answer.name}",
  );
  expect(input).toHaveTextContent("Hi Pet name");
  expect(screen.getByText("Rocky", { exact: false })).toBeVisible();
  await user.keyboard("{Backspace}");
  expect(screen.getByLabelText("Stored content")).toHaveTextContent("Hi");
  expect(input).not.toHaveTextContent("Pet name");
});

it("keeps a literal brace and multiple references while another is inserted inline", async () => {
  const user = userEvent.setup();
  render(<Input initial="{{{listing.name} / " />);
  const input = screen.getByRole("textbox", { name: "Content" });
  await user.click(input);
  window.getSelection()?.collapse(input.lastChild, 3);
  await user.keyboard("{{pet{Enter}");
  expect(screen.getByLabelText("Stored content").textContent).toBe(
    "{{{listing.name} / {listing.sample.answer.name}",
  );
  expect(input).toHaveTextContent("{Listing name / Pet name");
  await user.keyboard("{Backspace}");
  expect(screen.getByLabelText("Stored content").textContent).toBe("{{{listing.name} / ");
});

it("filters the text reference button's choices as the user types", async () => {
  const user = userEvent.setup();
  render(<Input />);
  await user.click(screen.getByRole("button", { name: "Use a reference for Content" }));
  await user.keyboard("pet{Enter}");
  expect(screen.getByLabelText("Stored content").textContent).toBe(
    "Hi {listing.sample.answer.name}",
  );
});

it("chips a complete typed reference with the whitespace the shared parser accepts", async () => {
  const user = userEvent.setup();
  render(<Input />);
  const input = screen.getByRole("textbox", { name: "Content" });
  await user.click(input);
  window.getSelection()?.collapse(input.firstChild, 3);
  await user.keyboard("{{ listing.name }");
  expect(screen.getByLabelText("Stored content").textContent).toBe("Hi {listing.name}");
});

it("says a text shows nothing when its reference has no value", () => {
  render(<Input initial="{listing.field.gone}" />);
  expect(screen.getByText("nothing").parentElement).toHaveTextContent(
    "Shows nothing on this image",
  );
});
