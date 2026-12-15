import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it } from "vitest";
import type { Context, Kind, Value } from "../../core/types";
import { Pictures } from "./pictures";
import { ValueField } from "./ValueField";

const context: Context = {
  listing: { name: "dog-shirt", design: "designs/dog.png", title: "Dog shirt" },
  fields: [
    { name: "accent", label: "Accent", kind: "colour", value: "#2f6fed" },
    { name: "font", label: "Typeface", kind: "font", value: "Caveat" },
  ],
};
function Field({ kind = "colour", initial = "#ffffff" }: { kind?: Kind; initial?: Value }) {
  const [value, setValue] = useState<Value>(initial);
  return (
    <Pictures value={{ context, assets: { "designs/dog.png": "/dog.png" } }}>
      <ValueField label="Value" kind={kind} value={value} onChange={setValue} />
      <output aria-label="Stored value">{String(value)}</output>
    </Pictures>
  );
}

it("offers fitting references, binds one and returns to the literal control", async () => {
  const user = userEvent.setup();
  render(<Field />);
  await user.click(screen.getByRole("button", { name: "Use a reference for Value" }));
  const popup = screen.getByRole("dialog", { name: "Choose reference" });
  expect(within(popup).getByRole("option", { name: /Accent listing.field.accent/ })).toBeVisible();
  expect(within(popup).queryByRole("option", { name: /Listing title/ })).not.toBeInTheDocument();
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("Stored value")).toHaveTextContent("{listing.image.colour_hex}");
  await user.click(screen.getByRole("button", { name: /Stop using Shirt colour swatch/ }));
  expect(screen.getByRole("radio", { name: "#ffffff" })).toBeVisible();
});

const dot = (root: Element) => root.querySelector(".editor-ref-dot");

it.each<[Kind, Value]>([
  ["colour", "{listing.field.accent}"],
  ["text", "Ink {listing.field.accent}"],
])("shows a linked colour's real colour on its chip in a %s value", (kind, initial) => {
  const { container } = render(<Field kind={kind} initial={initial} />);
  expect(dot(container)).toHaveStyle({ background: "#2f6fed" });
  expect(container.querySelector(".editor-kind-icon")).not.toBeInTheDocument();
});

it("keeps the colour icon on a linked colour with no value, and the kind's on other references", () => {
  const view = render(<Field initial="{listing.image.colour_hex}" />);
  expect(dot(view.container)).not.toBeInTheDocument();
  expect(view.container.querySelector('[data-kind="colour"]')).toBeInTheDocument();
  view.unmount();
  const { container } = render(<Field kind="text" initial="{listing.field.font}" />);
  expect(container.querySelector('[data-ref] [data-kind="font"]')).toBeInTheDocument();
});

it("accepts Font and Text references for a font setting", async () => {
  const user = userEvent.setup();
  render(<Field kind="font" initial="Montserrat" />);
  await user.click(screen.getByRole("button", { name: "Use a reference for Value" }));
  expect(screen.getByRole("option", { name: /Typeface listing.field.font/ })).toBeVisible();
  expect(screen.getByRole("option", { name: /Listing title listing.title/ })).toBeVisible();
  expect(
    screen.queryByRole("option", { name: /Accent listing.field.accent/ }),
  ).not.toBeInTheDocument();
  await user.type(screen.getByRole("textbox", { name: "Search references" }), "typeface");
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("Stored value")).toHaveTextContent("{listing.field.font}");
});

it("shows the resolved image in a chip's hover preview", async () => {
  const user = userEvent.setup();
  render(<Field kind="image" initial="{listing.design}" />);
  const chip = screen.getByText("Design", { exact: true });
  await user.hover(chip);
  const tip = screen.getByRole("tooltip");
  expect(within(tip).getByRole("img", { name: "Design on this image" })).toHaveAttribute(
    "src",
    "/dog.png",
  );
  await user.unhover(chip);
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});

it.each([
  ["{listing.field.gone}", "gone has no value on this listing"],
  ["{listing.unknown}", "Unknown reference {listing.unknown}"],
  ["{var.private}", "{var.private} works only inside a graphic component"],
])("explains a problematic reference %s beside its value", (initial, issue) => {
  render(<Field kind="text" initial={initial} />);
  expect(screen.getByRole("alert")).toHaveTextContent(issue);
});

it("offers only declared variables in a component and reports cycles in listing fields", async () => {
  const user = userEvent.setup();
  const variables = [
    {
      name: "caption",
      label: "Caption",
      kind: "text" as const,
      default: "Hi",
      expr: "Hi",
      where: "default" as const,
    },
  ];
  const view = render(
    <Pictures value={{ context, assets: {} }}>
      <ValueField
        label="Font"
        kind="font"
        value="Montserrat"
        where="component"
        vars={variables}
        onChange={() => undefined}
      />
    </Pictures>,
  );
  await user.click(screen.getByRole("button", { name: "Use a reference for Font" }));
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(screen.getByRole("option", { name: /Caption var.caption/ })).toBeVisible();
  await user.keyboard("{Escape}");
  view.rerender(
    <Pictures
      value={{
        context: {
          fields: [{ name: "cycle", label: "Cycle", kind: "text", value: "{listing.field.cycle}" }],
        },
        assets: {},
      }}
    >
      <ValueField
        label="Cycle"
        kind="text"
        value="{listing.field.cycle}"
        where="field"
        onChange={() => undefined}
      />
    </Pictures>,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Cycle refers back to itself");
});

it("reports an invalid component default while allowing listing references for a copy override", async () => {
  const user = userEvent.setup();
  render(
    <Pictures value={{ context, assets: {} }}>
      <ValueField
        label="Caption"
        kind="text"
        value="{listing.field.accent}"
        where="instance"
        previewWhere="default"
        onChange={() => undefined}
      />
    </Pictures>,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Accent can't be used in a variable's default",
  );
  await user.click(screen.getByRole("button", { name: "Use a reference for Caption" }));
  expect(screen.getByRole("option", { name: /Accent listing.field.accent/ })).toBeVisible();
});
