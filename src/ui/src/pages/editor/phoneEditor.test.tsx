import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionLink } from "../../components/ActionLink";
import type { Issue } from "../../types";
import { HeadAlert } from "./HeadAlert";
import { HeadAlertSlot } from "./headAlertSlot";
import { HeadMore } from "../../components/ui/HeadMore";
import { IssuesBanner } from "./IssuesBanner";
import { onPhone } from "../../test/touch";

/**
 * The editor's phone-only branches. jsdom has no `matchMedia`, so every
 * other test sees the desktop editor; here the phone query matches.
 */

beforeEach(() => onPhone());

afterEach(() => {
  vi.unstubAllGlobals();
});

const ISSUES: Issue[] = [
  { severity: "block", tab: "pricing", where: "Pricing", message: "No pricing plan" },
  { severity: "warn", tab: "details", where: "Listing Details › Tags", message: "No tags" },
] as Issue[];

describe("the phone issues banner", () => {
  it("starts folded to its summary and unfolds on Show", () => {
    render(<IssuesBanner issues={ISSUES} activeTab="variants" onJumpTo={vi.fn()} />);
    expect(screen.getByText(/1 to fix before deploying/)).toBeInTheDocument();
    expect(screen.queryByText("No pricing plan")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("No pricing plan")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("No pricing plan")).not.toBeInTheDocument();
  });

  it("folds again on a Fix, on its way to the tab", () => {
    const jump = vi.fn();
    render(<IssuesBanner issues={ISSUES} activeTab="variants" onJumpTo={jump} />);
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix: No tags" }));
    expect(jump).toHaveBeenCalledWith("details");
    expect(screen.queryByText("No pricing plan")).not.toBeInTheDocument();
  });
});

describe("an action's error", () => {
  it("shows under the phone head rather than in the closed sheet", () => {
    const slot = document.createElement("div");
    document.body.append(slot);
    render(
      <HeadAlertSlot value={slot}>
        <div data-testid="sheet">
          <HeadAlert>Could not delete x</HeadAlert>
        </div>
      </HeadAlertSlot>,
    );
    expect(slot).toHaveTextContent("Could not delete x");
    expect(screen.getByTestId("sheet")).toBeEmptyDOMElement();
    slot.remove();
  });

  it("stays beside its action without a slot", () => {
    render(
      <div data-testid="row">
        <HeadAlert>Could not delete x</HeadAlert>
      </div>,
    );
    expect(screen.getByTestId("row")).toHaveTextContent("Could not delete x");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not delete x");
  });
});

describe("the phone head's overflow", () => {
  it("opens the actions in a sheet, which closes once one is picked", () => {
    const retire = vi.fn();
    render(
      <HeadMore title="take-a-hike">
        <ActionLink icon={null} onClick={retire}>
          Retire
        </ActionLink>
      </HeadMore>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const sheet = screen.getByRole("dialog", { name: "take-a-hike" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Retire" }));
    expect(retire).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps a picked action mounted, so a confirmation it asks survives the sheet closing", () => {
    function AsksFirst() {
      const [asking, setAsking] = useState(false);
      return (
        <>
          <ActionLink icon={null} onClick={() => setAsking(true)}>
            Mark for deletion
          </ActionLink>
          {asking && <p>Delete take-a-hike?</p>}
        </>
      );
    }
    render(
      <HeadMore title="take-a-hike">
        <AsksFirst />
      </HeadMore>,
    );
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark for deletion" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Delete take-a-hike?")).toBeInTheDocument();
  });

  it("closes on Done", () => {
    render(
      <HeadMore title="take-a-hike">
        <span>nothing</span>
      </HeadMore>,
    );
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const sheet = screen.getByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
