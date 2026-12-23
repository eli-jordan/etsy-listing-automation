import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onPhone } from "../test/touch";
import { EditableName } from "./EditableName";

describe("EditableName", () => {
  it("opens in edit mode when there is no name yet", () => {
    render(<EditableName value="" onCommit={vi.fn()} />);
    expect(screen.getByLabelText("Listing name")).toBeTruthy();
  });

  it("shows a name it has as a heading until it is double-clicked", () => {
    render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    expect(screen.queryByLabelText("Listing name")).toBeNull();

    fireEvent.doubleClick(screen.getByRole("heading"));
    expect(screen.getByLabelText("Listing name")).toBeTruthy();
  });

  it("opens on Enter too, so renaming is not mouse-only", () => {
    render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole("heading"), { key: "Enter" });
    expect(screen.getByLabelText("Listing name")).toBeTruthy();
  });

  it("commits the trimmed text on Enter", () => {
    const onCommit = vi.fn();
    render(<EditableName value="" onCommit={onCommit} />);

    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "  my-shirt  " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onCommit).toHaveBeenCalledWith("my-shirt");
  });

  it("commits on blur", () => {
    const onCommit = vi.fn();
    render(<EditableName value="" onCommit={onCommit} />);

    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "my-shirt" } });
    fireEvent.blur(input);

    expect(onCommit).toHaveBeenCalledWith("my-shirt");
  });

  it("stays open after a commit until the name lands, then shows the new name", () => {
    const { rerender } = render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    fireEvent.doubleClick(screen.getByRole("heading"));
    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "go-for-a-walk" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByLabelText("Listing name")).toHaveValue("go-for-a-walk");

    rerender(<EditableName value="go-for-a-walk" onCommit={vi.fn()} />);
    expect(screen.queryByLabelText("Listing name")).toBeNull();
    expect(screen.getByRole("heading")).toHaveTextContent("go-for-a-walk");
  });

  it("drops a half-typed edit when the page moves to another listing", () => {
    const { rerender } = render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    fireEvent.doubleClick(screen.getByRole("heading"));
    fireEvent.change(screen.getByLabelText("Listing name"), { target: { value: "half" } });

    rerender(<EditableName value="cat-nap" onCommit={vi.fn()} />);
    expect(screen.getByRole("heading")).toHaveTextContent("cat-nap");
    fireEvent.doubleClick(screen.getByRole("heading"));
    expect(screen.getByLabelText("Listing name")).toHaveValue("cat-nap");
  });

  it("does not commit an empty name", () => {
    const onCommit = vi.fn();
    render(<EditableName value="" onCommit={onCommit} />);

    fireEvent.keyDown(screen.getByLabelText("Listing name"), { key: "Enter" });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("does not commit a name that has not changed", () => {
    const onCommit = vi.fn();
    render(<EditableName value="take-a-hike" onCommit={onCommit} />);

    fireEvent.doubleClick(screen.getByRole("heading"));
    fireEvent.blur(screen.getByLabelText("Listing name"));

    expect(onCommit).not.toHaveBeenCalled();
  });

  it("reverts on Escape without committing, so a stray double-click costs nothing", () => {
    const onCommit = vi.fn();
    render(<EditableName value="take-a-hike" onCommit={onCommit} />);

    fireEvent.doubleClick(screen.getByRole("heading"));
    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "something-else" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole("heading").textContent).toBe("take-a-hike");
  });

  it("commits the next name on blur after an earlier Escape", () => {
    const onCommit = vi.fn();
    render(<EditableName value="take-a-hike" onCommit={onCommit} />);
    fireEvent.doubleClick(screen.getByRole("heading"));
    fireEvent.keyDown(screen.getByLabelText("Listing name"), { key: "Escape" });

    fireEvent.doubleClick(screen.getByRole("heading"));
    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "my-shirt" } });
    fireEvent.blur(input);

    expect(onCommit).toHaveBeenCalledWith("my-shirt");
  });

  it("shows a refusal from the server and re-opens the field", () => {
    render(
      <EditableName
        value="take-a-hike"
        onCommit={vi.fn()}
        error={{ name: "take-a-hike", message: "that name is taken" }}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("that name is taken");
    expect(screen.getByLabelText("Listing name")).toBeTruthy();
  });

  it("clears the refusal once the name is being typed over", () => {
    render(
      <EditableName
        value=""
        onCommit={vi.fn()}
        error={{ name: "", message: "that name is taken" }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Listing name"), { target: { value: "other" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is read-only while a commit is in flight", () => {
    render(<EditableName value="" onCommit={vi.fn()} busy />);
    expect(screen.getByLabelText("Listing name").hasAttribute("readonly")).toBe(true);
  });
});

describe("the pencil beside a name", () => {
  afterEach(() => vi.unstubAllGlobals());
  const pencil = () => screen.getByRole("button", { name: "Rename" });

  it("opens the field, ready for typing", () => {
    render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "take-a-hike" })).not.toHaveAttribute("title");

    fireEvent.click(pencil());
    expect(screen.getByLabelText("Listing name")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
  });

  it.each(["Escape", "Enter"])("has the focus again after %s closes the field", (key) => {
    render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    fireEvent.click(pencil());
    fireEvent.keyDown(screen.getByLabelText("Listing name"), { key });
    expect(pencil()).toHaveFocus();
  });

  it("leaves the focus alone when the seller went elsewhere", () => {
    render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    fireEvent.click(pencil());
    fireEvent.blur(screen.getByLabelText("Listing name"));
    expect(pencil()).not.toHaveFocus();
  });

  it("puts the cursor in the open field of something not named yet", () => {
    render(<EditableName value="" onCommit={vi.fn()} />);
    const field = screen.getByLabelText("Listing name");
    field.blur();

    fireEvent.click(pencil());
    expect(field).toHaveFocus();
  });

  it("isn't a button on a phone, where the name itself is tapped", () => {
    onPhone();
    render(<EditableName value="take-a-hike" onCommit={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByTitle("Tap to rename"));
    expect(screen.getByLabelText("Listing name")).toBeInTheDocument();
  });
});
