import { act as press, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { OrderControlsCard } from "./OrderControls";

const RECEIPT = 9000000002;

const shipped: api.OrderControls = {
  custom: false,
  printify: "Shipped, on its way",
  etsy: "Shipped",
  follow_up: { label: "Send shipped note", next: "Shipped 6 Dec with USPS" },
  actions: [
    { action: "deliver", label: "Deliver", hint: "The carrier reports the parcel delivered." },
    { action: "review", label: "Leave a review", hint: "The buyer reviews the order on Etsy." },
    { action: "skip-wait", label: "Skip the delivery wait", hint: "Moves the shipment back." },
  ],
};

beforeEach(() => {
  vi.spyOn(api, "getControls").mockResolvedValue(shipped);
});
afterEach(() => vi.restoreAllMocks());

describe("the order's Printify, Etsy and follow-up controls", () => {
  it("shows where the order stands and the actions the server offers", async () => {
    render(<OrderControlsCard receipt={RECEIPT} say={vi.fn()} />);

    expect(await screen.findByText("Send shipped note")).toBeInTheDocument();
    expect(screen.getByText("Stock design")).toBeInTheDocument();
    expect(screen.getByText("Shipped, on its way")).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Deliver",
      "Leave a review",
      "Skip the delivery wait",
    ]);
  });

  it("runs an action and says what it did and which jobs ran", async () => {
    const act = vi.spyOn(api, "act").mockResolvedValue({
      text: "The carrier reported the parcel delivered.",
      ran: ["follow_ups"],
    });
    const say = vi.fn();
    render(<OrderControlsCard receipt={RECEIPT} say={say} />);

    const deliver = await screen.findByRole("button", { name: "Deliver" });
    await press(async () => fireEvent.click(deliver));

    expect(act).toHaveBeenCalledWith(RECEIPT, "deliver", undefined);
    expect(say).toHaveBeenCalledWith({
      text: "The carrier reported the parcel delivered. Ran follow_ups.",
    });
  });

  it("leaves a review with the stars and words chosen", async () => {
    const act = vi
      .spyOn(api, "act")
      .mockResolvedValue({ text: "The buyer left 3 stars.", ran: [] });
    render(<OrderControlsCard receipt={RECEIPT} say={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Leave a review" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Review"), { target: { value: "Fine" } });
    await press(async () => fireEvent.click(screen.getByRole("button", { name: "Leave review" })));

    expect(act).toHaveBeenCalledWith(RECEIPT, "review", { rating: 3, text: "Fine" });
  });

  it("says when nothing more happens to the order", async () => {
    vi.mocked(api.getControls).mockResolvedValue({ ...shipped, actions: [] });
    render(<OrderControlsCard receipt={RECEIPT} say={vi.fn()} />);

    expect(await screen.findByText("Nothing more happens to this order.")).toBeInTheDocument();
  });
});
