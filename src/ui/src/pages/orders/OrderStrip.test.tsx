import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderRow } from "../../api/orders";
import { ordersQuery } from "../../api/queries";
import { queryClient } from "../../shell/query";
import { fakeOrderPage } from "../../test/orderPage";
import { orderEvent, orderPage, orderRow, serveOrders } from "../../test/orders";
import { renderAt } from "../../test/router";
import { onPhone } from "../../test/touch";
import { OrderPage } from "../OrderPage";

const stream = fakeOrderPage();

const JO = orderRow({
  receipt: 1,
  buyer_first_name: "Jo",
  label: "Approve in Printify",
  ship_by: "2026-12-03T12:00:00Z",
});
const MARCO = orderRow({
  receipt: 2,
  buyer_first_name: "Marco",
  label: "Review revision",
  ship_by: "2026-12-06T12:00:00Z",
});
const SAM = orderRow({
  receipt: 3,
  buyer_first_name: null,
  label: "Send check-in",
  photo: null,
  ship_by: null,
});
const ALL = [SAM, MARCO, JO];

function open(receipt: number, orders: OrderRow[] = ALL) {
  const server = serveOrders({ orders }).on("GET", "/api/orders/{receipt}", ({ params }) =>
    orderPage({ receipt: Number(params.receipt) }),
  );
  const view = renderAt(`/orders/${receipt}`, { "/orders/:receipt": <OrderPage /> });
  return { server, router: view.router };
}

const strip = () => screen.findByRole("navigation", { name: "Orders that need you" });
const shown = (receipt: number) => screen.findByRole("heading", { name: `#${receipt}` });
const link = async (name: RegExp | string) => within(await strip()).getByRole("link", { name });

describe("the strip", () => {
  it("names who is either side, says where this order is, and goes to them", async () => {
    const { router } = open(2);

    expect(await link("Previous: Jo, Approve in Printify")).toHaveTextContent("PreviousJo");
    expect(within(await strip()).getByRole("button", { name: "2 of 3" })).toBeInTheDocument();
    await userEvent.click(await link("Next: The buyer, Send check-in"));

    await shown(3);
    expect(within(await strip()).getByRole("button", { name: "3 of 3" })).toBeInTheDocument();
    await act(() => router.navigate(-1));
    await shown(2);
  });

  it("keeps an arrow, but no link, at the end of the line", async () => {
    open(3);

    expect(await link(/^Previous: Marco/)).toBeInTheDocument();
    expect(within(await strip()).queryByRole("link", { name: /^Next/ })).toBeNull();
  });

  it("isn't there when no other order needs the seller", async () => {
    open(1, [JO, { ...MARCO, group: "waiting" }]);
    await shown(1);
    await waitFor(() => expect(queryClient.getQueryData(ordersQuery.queryKey)).toBeDefined());

    expect(screen.queryByRole("navigation", { name: "Orders that need you" })).toBeNull();
  });

  it("counts again when the order's own stream says something happened to it", async () => {
    open(2);
    await strip();
    serveOrders({ orders: [SAM, { ...MARCO, group: "waiting" }, JO] });
    act(() => stream.send({ ...orderEvent("status"), seq: 1 }));

    expect(await screen.findByRole("button", { name: "2 left" })).toBeInTheDocument();
  });
});

describe("its people", () => {
  it("show from the count: who they are, what each needs and when it ships", async () => {
    open(2);
    const count = within(await strip()).getByRole("button", { name: "2 of 3" });
    expect(count).toHaveAttribute("aria-expanded", "false");

    // Not user-event's: jsdom calls the focus of a mouse press visible, which opens it already.
    fireEvent.click(count);

    expect(count).toHaveAttribute("aria-expanded", "true");
    const people = within(await strip()).getByRole("list", { name: "Everyone who needs you" });
    expect(
      within(people)
        .getAllByRole("link")
        .map((each) => each.textContent),
    ).toEqual([
      "JoApprove in Printifyship tomorrow",
      "MarcoReview revisionship in 4 days",
      "?The buyerSend check-in",
    ]);
    expect(within(people).getByRole("link", { name: /Marco/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("close on Escape, and once one is chosen", async () => {
    open(2);
    const count = within(await strip()).getByRole("button", { name: "2 of 3" });
    await userEvent.click(count);
    await userEvent.keyboard("{Escape}");
    expect(count).toHaveAttribute("aria-expanded", "false");

    // Not user-event's: jsdom calls the focus of a mouse press visible, which opens it already.
    fireEvent.click(count);
    const people = within(await strip()).getByRole("list", { name: "Everyone who needs you" });
    await userEvent.click(within(people).getByRole("link", { name: /Jo/ }));

    await shown(1);
    expect(within(await strip()).getByRole("button", { name: "1 of 3" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("say when a parcel is overdue, and nothing of a date it has met", async () => {
    const late = { ...JO, ship_by: "2026-12-01T12:00:00Z" };
    const sent = { ...late, receipt: 4, shipped_at: "2026-12-01T12:00:00Z" };
    open(2, [late, MARCO, sent]);
    await userEvent.click(within(await strip()).getByRole("button", { name: "3 of 3" }));

    const people = within(await strip()).getByRole("list", { name: "Everyone who needs you" });
    expect(
      within(people)
        .getAllByRole("link")
        .map((each) => each.textContent),
    ).toEqual([
      "JoApprove in Printifywas due yesterday",
      "JoApprove in Printify",
      "MarcoReview revisionship in 4 days",
    ]);
  });
});

describe("J and K", () => {
  it("go to the next order and the one before, one a press", async () => {
    open(1);
    await strip();

    await userEvent.keyboard("j");
    await shown(2);
    await userEvent.keyboard("{j>3/}");
    await shown(3);
    await userEvent.keyboard("k");
    expect(await shown(2)).toBeInTheDocument();
  });

  it("do nothing at the ends", async () => {
    open(1);
    await strip();

    await userEvent.keyboard("k");

    expect(await shown(1)).toBeInTheDocument();
  });

  it.each(["{Control>}j{/Control}", "{Alt>}j{/Alt}", "{Meta>}j{/Meta}"])(
    "do nothing with %s",
    async (keys) => {
      open(1);
      await strip();

      await userEvent.keyboard(keys);

      expect(await shown(1)).toBeInTheDocument();
    },
  );

  it("do nothing while typing, or while a dialog is open", async () => {
    open(1);
    await strip();
    const field = document.body.appendChild(document.createElement("textarea"));
    await userEvent.type(field, "jk");
    await shown(1);
    field.remove();

    await userEvent.click(screen.getByRole("button", { name: "Edit mockup" }));
    screen.getByRole("dialog");
    await userEvent.keyboard("j");

    expect(await shown(1)).toBeInTheDocument();
  });
});

describe("on a phone", () => {
  beforeEach(() => onPhone());

  it("is two arrows that say who they go to, and nothing else", async () => {
    open(2);

    expect(await link("Previous: Jo, Approve in Printify")).toBeInTheDocument();
    expect(await strip()).toHaveTextContent("");
    expect(within(await strip()).queryByRole("button")).toBeNull();
    expect(within(await strip()).queryByRole("list")).toBeNull();
    await userEvent.click(await link("Next: The buyer, Send check-in"));

    await shown(3);
    expect(within(await strip()).queryByRole("link", { name: /^Next/ })).toBeNull();
    expect(await link(/^Previous: Marco/)).toBeInTheDocument();
  });
});

describe("the page around it", () => {
  it("shows an order that was read ahead at once, scrolled to its top", async () => {
    const scrolled = vi.spyOn(window, "scrollTo").mockReturnValue();
    const { server, router } = open(1);
    await waitFor(() => expect(server.sent("GET", "/api/orders/2")).toHaveLength(1));
    await act(async () => {});
    expect(scrolled).not.toHaveBeenCalled();

    await act(() => router.navigate("/orders/2"));

    expect(screen.getByRole("heading", { name: "#2" })).toBeInTheDocument();
    expect(scrolled).toHaveBeenCalledWith(0, 0);
    expect(server.sent("GET", "/api/orders/2")).toHaveLength(1);
  });
});
