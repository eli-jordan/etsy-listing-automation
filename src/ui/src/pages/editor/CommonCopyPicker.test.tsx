import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onPhone } from "../../test/touch";
import { CommonCopyPicker } from "./CommonCopyPicker";

const scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => vi.unstubAllGlobals());

function openMenu() {
  render(
    <CommonCopyPicker
      value={null}
      items={[{ ref: "common/care.md", title: "Care", summary: null }]}
      own={{ title: "Write inline body" }}
      searchLabel="Search"
      listLabel="Sources"
      onSelect={() => undefined}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Write inline body" }));
}

describe("CommonCopyPicker's menu", () => {
  it("is scrolled into view on a phone, where the field may sit low on the screen", () => {
    onPhone();
    openMenu();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("is left where it opens on a desktop", () => {
    openMenu();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("CommonCopyPicker's groups and actions", () => {
  const items = [
    {
      ref: "common-copy/proof.md",
      title: "Proof",
      group: "Messages",
      tag: "Shop default",
    },
    { ref: "common-copy/care.md", title: "Care", summary: "Wash cold", group: "Snippets" },
  ];

  it("heads each group once and shows a file's tag and summary", () => {
    render(
      <CommonCopyPicker
        value="common-copy/proof.md"
        items={items}
        own={{ title: "Written for this listing", meta: "Saved with this listing only" }}
        searchLabel="Search"
        listLabel="Sources"
        showSummaries
        detailedTrigger
        onSelect={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Proof common-copy\/proof\.md/ }));

    expect(screen.getByText("Messages")).toBeInTheDocument();
    expect(screen.getByText("Snippets")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Proof" })).toHaveTextContent("Shop default");
    expect(screen.getByRole("option", { name: "Proof" })).not.toHaveTextContent("listing");
    expect(screen.getByText("Wash cold")).toBeInTheDocument();
  });

  it("runs its create action and closes", () => {
    const onCreate = vi.fn();
    render(
      <CommonCopyPicker
        value={null}
        items={items}
        own={{ title: "Written for this listing" }}
        searchLabel="Search"
        listLabel="Sources"
        create={{ label: "New file", onCreate }}
        onSelect={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Written for this listing" }));
    fireEvent.click(screen.getByRole("button", { name: "New file" }));

    expect(onCreate).toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("picks the one match on Enter", () => {
    const onSelect = vi.fn();
    render(
      <CommonCopyPicker
        value={null}
        items={items}
        own={{ title: "Inline" }}
        searchLabel="Search"
        listLabel="Sources"
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Inline" }));
    const search = screen.getByRole("searchbox", { name: "Search" });
    fireEvent.change(search, { target: { value: "care" } });
    fireEvent.keyDown(search, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith("common-copy/care.md");
  });
});
