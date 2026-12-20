import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import { must } from "../test/helpers";
import { renderAt } from "../test/router";
import { drag, onPhone, swipeCardOpen } from "../test/touch";
import { ListCard, ListCards, type SwipeAction } from "./ListCard";

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderCard(actions: SwipeAction[]) {
  renderAt("/", {
    "/": (
      <ListCards label="Things">
        <ListCard title="Night hike" tint="needs" open="/things/night-hike" actions={actions}>
          <button type="button">In the body</button>
        </ListCard>
      </ListCards>
    ),
    "/things/:name": <Where />,
  });
  return within(screen.getByRole("list", { name: "Things" })).getByRole("listitem");
}

afterEach(() => vi.unstubAllGlobals());

describe("ListCard", () => {
  it("opens what it shows from a tap anywhere, with the body's controls above that", () => {
    const card = renderCard([]);

    expect(within(card).getByRole("button", { name: "In the body" })).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("link", { name: "Night hike" }));

    expect(screen.getByTestId("where")).toHaveTextContent("/things/night-hike");
  });

  it("shows its actions only once swiped left, and a tap on one runs it and closes", () => {
    onPhone();
    const approve = vi.fn();
    const card = renderCard([
      { label: "Approve", icon: null, tone: "ok", onPress: approve },
      { label: "Open on Etsy", short: "Etsy", icon: null, tone: "link", href: "https://etsy.com" },
    ]);
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();

    swipeCardOpen(card);
    expect(screen.getByRole("link", { name: "Open on Etsy" })).toHaveAttribute(
      "href",
      "https://etsy.com",
    );
    expect(screen.getByText("Etsy")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    expect(approve).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("closes on a tap while open, rather than opening what it shows", () => {
    onPhone();
    const card = renderCard([{ label: "Approve", icon: null, tone: "ok", onPress: vi.fn() }]);

    swipeCardOpen(card);
    // A tap: the finger down, then its click.
    const link = within(card).getByRole("link", { name: "Night hike" });
    fireEvent.pointerDown(link);
    fireEvent.click(link);

    expect(screen.queryByTestId("where")).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("closes again on a swipe right", () => {
    onPhone();
    const card = renderCard([{ label: "Approve", icon: null, tone: "ok", onPress: vi.fn() }]);

    swipeCardOpen(card);
    act(() => drag(must(card.lastElementChild), [80, 40], [300, 40]));

    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("closes on a press anywhere outside it, so one card is open at a time", () => {
    onPhone();
    const card = renderCard([{ label: "Approve", icon: null, tone: "ok", onPress: vi.fn() }]);

    swipeCardOpen(card);
    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("has no swipe without actions", () => {
    onPhone();
    const card = renderCard([]);

    swipeCardOpen(card);

    expect(within(card).getAllByRole("button")).toHaveLength(1);
  });
});
