import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NotRightMenu } from "./NotRight";

const choices = [{ value: "question" as const, label: "Question" }];

it("picks a correction and closes on a click away or Escape", () => {
  const onPick = vi.fn();
  render(<NotRightMenu choices={choices} onPick={onPick} />);
  const toggle = screen.getByRole("button", { name: "Not right?" });

  fireEvent.click(toggle);
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();

  fireEvent.click(toggle);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();

  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("menuitem", { name: "Mark as question" }));
  expect(onPick).toHaveBeenCalledWith("question");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});
