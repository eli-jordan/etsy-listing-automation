import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { expect, it, vi } from "vitest";
import { useModal } from "../../../hooks/useModal";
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

function Dialog({ onEscape }: { onEscape: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onEscape);
  return (
    <div ref={box}>
      <Input />
    </div>
  );
}

it.each(["typed", "added by its button"])(
  "Escape closes the list and takes back a brace %s, not the dialog",
  async (how) => {
    const user = userEvent.setup();
    const closeDialog = vi.fn();
    render(<Dialog onEscape={closeDialog} />);
    const input = screen.getByRole("textbox", { name: "Content" });
    if (how === "typed") {
      await user.click(input);
      window.getSelection()?.collapse(input.firstChild, 3);
      await user.keyboard("{{");
    } else await user.click(screen.getByRole("button", { name: "Use a reference for Content" }));
    await user.keyboard("ti");
    expect(screen.getByRole("listbox")).toBeVisible();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText("Stored content").textContent).toBe("Hi ti");
    expect(input).toHaveFocus();
    expect(closeDialog).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(closeDialog).toHaveBeenCalledOnce();
  },
);

it("still picks with Tab while the list is open in a dialog", async () => {
  const user = userEvent.setup();
  render(<Dialog onEscape={() => {}} />);
  await user.click(screen.getByRole("button", { name: "Use a reference for Content" }));
  await user.keyboard("pet{Tab}");
  expect(screen.getByLabelText("Stored content").textContent).toBe(
    "Hi {listing.sample.answer.name}",
  );
});
