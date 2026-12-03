import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { OrderRun } from "../../api/orders";
import { nextCard, orderPage, presentation } from "../../test/orders";
import { NextCard } from "./NextCard";

const LINK = "https://app.t3.codes/threads/p/t1";

function run(over: Partial<OrderRun> = {}): OrderRun {
  return {
    id: "4271093384-2",
    receipt: 4271093384,
    job: "generate",
    notes: "",
    state: "running",
    queued_at: "2026-12-02T14:00:00Z",
    started_at: "2026-12-02T14:00:01Z",
    ended_at: null,
    thread_id: "t1",
    link: LINK,
    versions: [],
    log: [],
    photo_problem: null,
    messages: [],
    resumed_at: null,
    ...over,
  };
}

const generating = (runs: OrderRun[]) =>
  orderPage(
    { status: "generating" },
    {
      runs,
      presentation: presentation({
        label: "Generating",
        tone: "busy",
        group: "waiting",
        stage: 1,
        next: nextCard({
          title: "The design agent is working",
          primary: { label: "Generating…", does: "wait" },
          secondary: [],
        }),
      }),
    },
  );

describe("a design run that is still working", () => {
  it("offers its agent session as soon as the app has found the thread", () => {
    render(<NextCard page={generating([run()])} act={vi.fn()} refusal="" />);

    const link = screen.getByRole("link", { name: "Open agent session" });
    expect(link).toHaveAttribute("href", LINK);
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("offers nothing before the thread is found", () => {
    render(
      <NextCard
        page={generating([run({ thread_id: null, link: null })])}
        act={vi.fn()}
        refusal=""
      />,
    );

    expect(screen.queryByRole("link", { name: /Open agent session/ })).not.toBeInTheDocument();
  });

  it("names each run's job when more than one is working", () => {
    const classify = run({ id: "4271093384-3", job: "classify", link: `${LINK}-c` });

    render(<NextCard page={generating([run(), classify])} act={vi.fn()} refusal="" />);

    expect(screen.getByRole("link", { name: "Open agent session (generate)" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open agent session (classify)" })).toHaveAttribute(
      "href",
      `${LINK}-c`,
    );
  });

  it("leaves an ended run's session to its timeline entry", () => {
    render(<NextCard page={generating([run({ state: "finished" })])} act={vi.fn()} refusal="" />);

    expect(screen.queryByRole("link", { name: /Open agent session/ })).not.toBeInTheDocument();
  });
});
