import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { OrderPage } from "./OrderPage";

/** The simulator's sold-order page is shaped as Etsy's, for the extension to send from: the
 * order's drawer, its Message buyer reply box and its Update ship by date dialog. */

const RECEIPT = 9000000001;
const AT = "2026-12-21T09:00:00Z";
const SHIP_BY = "2026-12-28T23:59:59Z";
const DAY = 86_400;

const overview: api.Overview = {
  workspace: "C:/sim",
  copied_from: null,
  copied_at: null,
  conversations: [
    {
      receipt: RECEIPT,
      buyer: "Maya Reyes",
      place: "Leeds, United Kingdom",
      unread: false,
      last_message: "A birthday present!",
      last_sender: null,
      last_at: AT,
      order: { status: "printing", reminder: null, print_anyway: null },
      phase: "custom",
      follow_up: null,
      ship_by: SHIP_BY,
    },
  ],
};

const say = vi.fn();
const refresh = vi.fn().mockResolvedValue(undefined);
const message: api.Message = { id: "9", sender: "seller", text: "", at: AT, files: [] };

beforeEach(() => {
  vi.spyOn(api, "sendMessage").mockResolvedValue(message);
  vi.spyOn(api, "moveShipBy").mockResolvedValue(message);
});

afterEach(() => vi.restoreAllMocks());

const page = () =>
  render(<OrderPage receipt={RECEIPT} overview={overview} refresh={refresh} say={say} />);
const drawer = () => screen.getByRole("complementary", { name: "Order from Maya Reyes" });

describe("the simulator's order page", () => {
  it("opens a reply box in the drawer from Message buyer, filled with the order's link", async () => {
    page();

    await userEvent.click(within(drawer()).getByRole("button", { name: "Message buyer" }));
    const box = within(drawer()).getByPlaceholderText("Type your reply");
    expect(box).toHaveValue(`${location.origin}/your/purchases/${RECEIPT}`);
    expect(box).toHaveAttribute("name", "message");
    await userEvent.clear(box);
    await userEvent.type(box, "Here is your proof");
    await userEvent.click(within(drawer()).getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(api.sendMessage).toHaveBeenCalledWith(RECEIPT, "seller", "Here is your proof", []),
    );
    await waitFor(() =>
      expect(within(drawer()).queryByPlaceholderText("Type your reply")).toBeNull(),
    );
  });

  it("moves the ship-by date from the order's menu and sends the note", async () => {
    page();

    await userEvent.click(within(drawer()).getByRole("button", { name: "Order actions" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Update ship by date" }));
    const dialog = screen.getByRole("dialog", { name: "Update ship by date" });
    const later = Date.parse(SHIP_BY) / 1000 + 7 * DAY;
    await userEvent.selectOptions(within(dialog).getByLabelText("New ship by date"), String(later));
    const note = within(dialog).getByLabelText("Note to buyer");
    await userEvent.clear(note);
    await userEvent.type(note, "A week later, sorry!");
    await userEvent.click(within(dialog).getByRole("button", { name: "Update and message buyer" }));

    await waitFor(() =>
      expect(api.moveShipBy).toHaveBeenCalledWith(
        RECEIPT,
        new Date(later * 1000).toISOString(),
        "A week later, sorry!",
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
