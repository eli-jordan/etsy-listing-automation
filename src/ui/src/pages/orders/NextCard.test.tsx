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

const THREAD = { thread_id: "t1", link: LINK, started_at: "2026-12-02T14:00:01Z" };

const generating = (runs: OrderRun[], thread: typeof THREAD | null = THREAD) =>
  orderPage(
    { status: "generating" },
    {
      runs,
      thread,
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

describe("the order's agent session", () => {
  it("links the order's one T3 thread once it exists", () => {
    render(<NextCard page={generating([run()])} act={vi.fn()} refusal="" />);

    const [link] = screen.getAllByRole("link", { name: "Open agent session" });
    expect(link).toHaveAttribute("href", LINK);
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("offers nothing before the order has a thread", () => {
    render(<NextCard page={generating([run()], null)} act={vi.fn()} refusal="" />);

    expect(screen.queryByRole("link", { name: /Open agent session/ })).not.toBeInTheDocument();
  });

  it("is one link however many runs are working", () => {
    const classify = run({ id: "4271093384-3", job: "classify" });

    render(<NextCard page={generating([run(), classify])} act={vi.fn()} refusal="" />);

    expect(screen.getAllByRole("link", { name: "Open agent session" })).toHaveLength(1);
  });

  it("stays once the runs have ended", () => {
    render(<NextCard page={generating([run({ state: "finished" })])} act={vi.fn()} refusal="" />);

    expect(screen.getByRole("link", { name: "Open agent session" })).toHaveAttribute("href", LINK);
  });
});
