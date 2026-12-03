import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CustomSummary, DesignSource } from "./DesignSource";
import { keptSetup } from "./perOrder";

const LOCK = "Deployed with one design file, so it stays one.";

function renderSwitch(kind: "stock" | "custom", lockReason: string | null = null) {
  const onPick = vi.fn();
  render(
    <DesignSource kind={kind} lockReason={lockReason} onPick={onPick}>
      <p>picker</p>
    </DesignSource>,
  );
  const group = screen.getByRole("radiogroup", { name: "Where the design comes from" });
  return {
    onPick,
    stock: within(group).getByRole("radio", { name: "One design file" }),
    custom: within(group).getByRole("radio", { name: "Designed per order" }),
  };
}

describe("DesignSource", () => {
  it("has no Design heading: the two options name the design themselves", () => {
    renderSwitch("stock");
    expect(screen.queryByText("Design", { exact: true })).toBeNull();
    expect(screen.getByText("picker")).toBeInTheDocument();
  });

  it("checks the listing's kind and says what it means", () => {
    const { stock, custom } = renderSwitch("stock");
    expect(stock).toHaveAttribute("aria-checked", "true");
    expect(custom).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Every order prints the file you choose here.")).toBeInTheDocument();
  });

  it("picks the other kind, and does nothing for the one already on", () => {
    const { onPick, stock, custom } = renderSwitch("custom");
    expect(screen.getByText(/Each order gets its own design/)).toBeInTheDocument();
    fireEvent.click(custom);
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(stock);
    expect(onPick).toHaveBeenCalledWith("stock");
  });

  it("disables the other kind once locked, and says why", () => {
    const { onPick, stock, custom } = renderSwitch("stock", LOCK);
    expect(custom).toBeDisabled();
    expect(custom).toHaveAttribute("title", LOCK);
    expect(stock).toBeEnabled();
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    fireEvent.click(custom);
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe("CustomSummary", () => {
  it("points a fresh setup at Customisation, naming what is still to do", () => {
    const onOpen = vi.fn();
    const { container } = render(
      <CustomSummary
        styleReference={null}
        styleUrl={null}
        counts={{ questions: 0, samples: 0 }}
        onOpen={onOpen}
      />,
    );
    expect(screen.getByText("Style not set")).toHaveClass("design-source__todo");
    expect(screen.getByText("No buyer questions")).toHaveClass("design-source__todo");
    expect(screen.getByText("No samples yet")).toBeInTheDocument();
    expect(container.querySelector(".design-source__thumb--empty")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set up in Customisation" }));
    expect(onOpen).toHaveBeenCalled();
  });

  it("shows the style reference and counts of a setup under way", () => {
    render(
      <CustomSummary
        styleReference="./western-badge.webp"
        styleUrl="/style.webp"
        counts={{ questions: 1, samples: 3 }}
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByRole("img", { name: "Style reference" })).toHaveAttribute(
      "src",
      "/style.webp",
    );
    expect(screen.getByText("Style: western-badge.webp")).toBeInTheDocument();
    expect(screen.getByText("1 buyer question")).toBeInTheDocument();
    expect(screen.getByText("3 samples")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit in Customisation" })).toBeInTheDocument();
  });

  it("leaves the sample count out until the samples have loaded", () => {
    render(
      <CustomSummary
        styleReference={null}
        styleUrl={null}
        counts={{ questions: 2, samples: null }}
        onOpen={() => undefined}
      />,
    );
    expect(screen.queryByText(/sample/)).toBeNull();
  });
});

describe("keptSetup", () => {
  const custom = {
    brief: "",
    style_reference: null,
    messages: {},
    questions: [],
    proofs: [{ model: "gpt-image-2" }],
    proof_mockup: null,
  };

  it("is empty when nothing was set up", () => {
    expect(keptSetup(null, 0)).toEqual([]);
    expect(keptSetup(custom, 0)).toEqual([]);
  });

  it("names the style, the questions and the samples", () => {
    const question = {
      id: "photo",
      type: "photo" as const,
      label: "Photo",
      fills: "subject",
      options: [],
      required: true,
    };
    expect(keptSetup({ ...custom, brief: "A badge", questions: [question, question] }, 1)).toEqual([
      "the style",
      "the 2 buyer questions",
      "the 1 sample",
    ]);
  });
});
