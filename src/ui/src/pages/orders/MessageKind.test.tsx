import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeApi, type FakeApi, refusal } from "../../test/api";
import { AskingCard, PlacedTag } from "./MessageKind";

const RECEIPT = 4270000001;
const SAID = "Hope the parcel turned up safely!";

let server: FakeApi;

beforeEach(() => {
  server = fakeApi().on("POST", "/api/orders/{receipt}/messages/{message}/kind", () => ({}));
});

afterEach(() => vi.restoreAllMocks());

/** The kinds the seller tagged message `s1` with. */
const tagged = () =>
  server.sent("POST", `/api/orders/${RECEIPT}/messages/s1/kind`).map((t) => t.body);

describe("AskingCard", () => {
  const asking = {
    message_id: "s1",
    text: SAID,
    kinds: [
      { kind: "delivered", label: "Check-in" },
      { kind: "review-request", label: "Review request" },
      { kind: "own_words", label: "Your own words" },
    ],
  };

  it("quotes the message and tags it as the button pressed", async () => {
    const onTagged = vi.fn();
    render(<AskingCard asking={asking} receipt={RECEIPT} onTagged={onTagged} />);

    const card = screen.getByRole("region", { name: "What was this message?" });
    expect(card).toHaveTextContent(`“${SAID}”`);
    expect(screen.getByRole("button", { name: "Review request" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "My own words" }));

    await waitFor(() => expect(tagged()).toEqual([{ kind: "own_words" }]));
    await waitFor(() => expect(onTagged).toHaveBeenCalled());
  });

  it("says why the app refused the answer", async () => {
    server.on("POST", "/api/orders/{receipt}/messages/{message}/kind", () =>
      refusal(409, "Not this one."),
    );
    const onTagged = vi.fn();
    render(<AskingCard asking={asking} receipt={RECEIPT} onTagged={onTagged} />);

    await userEvent.click(screen.getByRole("button", { name: "Check-in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Not this one.");
    expect(onTagged).not.toHaveBeenCalled();
  });
});

describe("PlacedTag", () => {
  const placed = {
    kind: "proof",
    label: "Proof",
    by: "classifier" as const,
    others: [{ kind: "own_words", label: "Your own words" }],
  };

  it("re-tags the message once the seller confirms", async () => {
    const onTagged = vi.fn();
    render(<PlacedTag placed={placed} receipt={RECEIPT} message="s1" onTagged={onTagged} />);
    expect(screen.getByText("Proof")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Not right?" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Mark as your own words" }));
    expect(screen.getByText(/stays where it moved/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(tagged()).toEqual([{ kind: "own_words" }]));
    await waitFor(() => expect(onTagged).toHaveBeenCalled());
  });
});
