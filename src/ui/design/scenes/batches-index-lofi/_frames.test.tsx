import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AddDesigns from "./add-designs";
import TableDirection from "./a-table";
import TemplateDirection from "./b-by-template";
import ListDetailDirection from "./c-list-detail";

const directions = [
  ["A table", TableDirection],
  ["B by template", TemplateDirection],
  ["C list and detail", ListDetailDirection],
] as const;

describe("Batches page wireframes", () => {
  it.each(directions)("%s highlights Batches in the nav and offers New batch and Add designs", (_, Frame) => {
    render(<Frame />);

    const nav = screen.getByRole("navigation");
    expect(within(nav).getByText("Batches")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "New batch" })).toHaveAttribute("data-goto", "batch-create-lofi/new-batch");
    const adds = screen.getAllByRole("button", { name: /Add designs/ });
    expect(adds.length).toBeGreaterThan(0);
    for (const add of adds) expect(add).toHaveAttribute("data-goto", "batches-index-lofi/add-designs");
  });

  it("A shows every batch with its status, and failures beside it", () => {
    render(<TableDirection />);

    expect(screen.getAllByRole("row")).toHaveLength(9);
    expect(screen.getByText("2 need retry")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue staging" })).toHaveAttribute("data-goto", "batch-create-lofi/staging");
  });

  it("Add designs stages into the batch's frozen template copy under the 25 cap", () => {
    render(<AddDesigns />);

    expect(screen.getByText(/frozen 26 Nov/)).toBeInTheDocument();
    expect(screen.getByText(/of 25 per upload/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 6 listings to batch" })).toHaveAttribute(
      "data-goto",
      "batch-create-lofi/batch-summary",
    );
  });
});
