import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import { useAddressFilters } from "../hooks/useAddressFilters";
import { choiceTexts, pickFilter, removeFilter } from "../test/filters";
import { renderAt } from "../test/router";
import { onPhone } from "../test/touch";
import { FilterSearch } from "./FilterSearch";
import { finishedToken, optionsOf } from "./filterTokens";

const ITEMS = [
  { status: "draft", type: "custom" },
  { status: "draft", type: "stock" },
  { status: "live", type: "stock" },
];

/** A list page's search, its filters in the address, and the address beside it. */
function Harness() {
  const { param, set, query, setQuery } = useAddressFilters();
  const status = param("status") || "all";
  const type = param("type") || "all";
  const groups = [
    {
      key: "status",
      title: "Status",
      value: status,
      options: optionsOf(ITEMS, (item) => item.status, { draft: "Draft", live: "Live" }, status),
      onChange: (value: string) => set("status", value === "all" ? "" : value),
    },
    {
      key: "type",
      title: "Type",
      value: type,
      options: optionsOf(ITEMS, (item) => item.type, { stock: "Stock", custom: "Custom" }, type),
      onChange: (value: string) => set("type", value === "all" ? "" : value),
    },
  ];
  const { search } = useLocation();
  return (
    <>
      <FilterSearch
        groups={groups}
        query={query}
        onQuery={setQuery}
        label="things"
        placeholder="Search things…"
        total={ITEMS.length}
      />
      <p data-testid="where">{search}</p>
    </>
  );
}

function renderHarness(path = "/list") {
  renderAt(path, { "/list": <Harness /> });
  return screen.getByRole("searchbox", { name: "Search things" });
}

const where = () => screen.getByTestId("where").textContent;

afterEach(() => vi.unstubAllGlobals());

describe("finishedToken", () => {
  it("reads a key:value the text ends with, once a space finishes it", () => {
    expect(finishedToken("red status:draft ")).toEqual({
      rest: "red",
      key: "status",
      value: "draft",
    });
    expect(finishedToken("Status:Needs_You ")).toEqual({
      rest: "",
      key: "status",
      value: "Needs-You",
    });
  });

  it("leaves an unfinished token, or one with no value, as text", () => {
    expect(finishedToken("status:draft")).toBeNull();
    expect(finishedToken("status: ")).toBeNull();
    expect(finishedToken("plain words ")).toBeNull();
  });
});

describe("optionsOf", () => {
  it("lists the values some item has, in the labels' order, with their counts", () => {
    expect(
      optionsOf(ITEMS, (item) => item.status, { live: "Live", draft: "Draft" }, "all"),
    ).toEqual([
      { value: "live", label: "Live", count: 1 },
      { value: "draft", label: "Draft", count: 2 },
    ]);
  });

  it("keeps the chosen value though no item has it", () => {
    expect(
      optionsOf(ITEMS, (item) => item.status, { draft: "Draft", gone: "Gone" }, "gone").map(
        (option) => option.value,
      ),
    ).toEqual(["draft", "gone"]);
  });
});

describe("FilterSearch", () => {
  it("makes a chip of a typed key:value and a space, keeping the words before it", () => {
    const field = renderHarness();

    fireEvent.change(field, { target: { value: "mug type:custom " } });

    expect(screen.getByRole("button", { name: "Remove type:custom" })).toBeInTheDocument();
    expect(field).toHaveValue("mug");
    expect(where()).toBe("?type=custom&q=mug");
    expect(screen.getByRole("button", { name: "Filters (1 on)" })).toBeInTheDocument();
  });

  it("keeps a token no filter knows as plain text", () => {
    const field = renderHarness();

    fireEvent.change(field, { target: { value: "colour:red " } });

    expect(field).toHaveValue("colour:red ");
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("removes a chip with its x, and the last one with Backspace in an empty field", () => {
    const field = renderHarness("/list?status=draft&type=stock");

    removeFilter("type:stock");
    expect(where()).toBe("?status=draft");

    fireEvent.keyDown(field, { key: "Backspace" });
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(where()).toBe("");
  });

  it("keeps Backspace in a field with text for the text", () => {
    const field = renderHarness("/list?status=draft&q=red");

    fireEvent.keyDown(field, { key: "Backspace" });

    expect(screen.getByRole("button", { name: "Remove status:draft" })).toBeInTheDocument();
  });

  it("opens with the address's search and filters", () => {
    const field = renderHarness("/list?q=red&status=live");

    expect(field).toHaveValue("red");
    expect(screen.getByRole("button", { name: "Remove status:live" })).toBeInTheDocument();
  });

  it("sets a filter from the choices under its button, each with its count", () => {
    renderHarness();

    expect(choiceTexts("Status")).toEqual(["Any3", "Draft2", "Live1"]);
    expect(screen.getByRole("dialog", { name: "Filter things" })).toBeInTheDocument();
    pickFilter("Status", "Live");

    expect(where()).toBe("?status=live");
    expect(screen.getByRole("button", { name: "Remove status:live" })).toBeInTheDocument();
  });

  it("closes the desktop's choices on a click outside them", () => {
    renderHarness();
    choiceTexts("Status");

    fireEvent.mouseDown(document.body);

    expect(screen.queryByRole("dialog", { name: "Filter things" })).toBeNull();
  });

  it("shows the choices in a sheet on a phone", () => {
    onPhone();
    renderHarness();

    pickFilter("Type", "Custom");

    expect(screen.getByRole("dialog", { name: "Filter things" })).toBeInTheDocument();
    expect(where()).toBe("?type=custom");
  });
});
