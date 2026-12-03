import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Prototype from "./v3-5-prototype";

const tab = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));
const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement;

describe("Custom designs settings, V3 clickable", () => {
  afterEach(() => vi.useRealTimers());

  it("redraws the order timeline and revision prices from the fields", () => {
    render(<Prototype />);

    fireEvent.change(field("Reply within, hours"), { target: { value: "30" } });
    fireEvent.change(field("Free revisions"), { target: { value: "3" } });
    fireEvent.change(field("Extra revision price, US dollars"), { target: { value: "" } });

    expect(screen.getByText("After 30 hours, no reply")).toBeInTheDocument();
    expect(screen.getByText("Revision 4")).toBeInTheDocument();
    expect(screen.getByText("a small fee each, by Etsy custom order")).toBeInTheDocument();

    fireEvent.change(field("Print anyway after, hours"), { target: { value: "12" } });
    expect(screen.getByRole("alert")).toHaveTextContent("At least the reply time (30 hours)");
  });

  it("takes the T3 project from none, through Set up, to ready", () => {
    vi.useFakeTimers();
    render(<Prototype />);
    tab(/Design agent/);

    fireEvent.click(screen.getByRole("button", { name: "Choose a T3 project" }));
    const projects = screen.getByRole("listbox", { name: "T3 projects" });
    expect(within(projects).getByRole("button", { name: /marver/ })).toBeDisabled();
    fireEvent.click(within(projects).getByRole("button", { name: /naturally-inked-studio-workspace/ }));

    expect(screen.getByText("Needs setup")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Set up" }));
    expect(screen.getByText("Setting up…")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("puts Kittl first once the credits a day are over the reserve", () => {
    render(<Prototype />);
    tab(/Design agent/);

    expect(screen.getByText("Kie goes first today")).toBeInTheDocument();
    fireEvent.change(field("Kittl credits kept a day"), { target: { value: "5" } });
    expect(screen.getByText("Goes first")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Kie only" }));
    expect(screen.queryByText(/credits left · 7 a day/)).toBeNull();
  });

  it("previews a message with each sample order, leaving out a line with no value", () => {
    render(<Prototype />);
    tab(/Buyer messages/);

    expect(screen.getByText(/likes it!/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Tom · no pet name" }));
    expect(screen.queryByText(/likes it!/)).toBeNull();
    expect(screen.getByText("1 line left out: this order has no value for it.")).toBeInTheDocument();
  });

  it("picks a message's file from common copy by search, and makes a new one", () => {
    render(<Prototype />);
    tab(/Buyer messages/);

    fireEvent.click(screen.getByRole("button", { name: /Proof common-copy\/buyer-message-proof\.md/ }));
    fireEvent.change(screen.getByLabelText("Search common copy"), { target: { value: "holiday" } });
    const files = screen.getByRole("listbox", { name: "Common copy files" });
    expect(within(files).getAllByRole("option")).toHaveLength(1);
    fireEvent.click(within(files).getByRole("option", { name: /Proof, holiday rush/ }));

    expect(screen.getByRole("button", { name: /Proof, holiday rush common-copy/ })).toBeInTheDocument();
    expect(screen.getByText("Uses Proof, holiday rush")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Proof, holiday rush common-copy/ }));
    fireEvent.click(screen.getByRole("button", { name: "New file from this text" }));
    expect(screen.getByText("common-copy/buyer-message-proof-2.md", { selector: ".cda-file" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Edit" })).toHaveAttribute("aria-checked", "true");
  });

  it("edits the file with live preview, placeholder chips and Reset to default", () => {
    render(<Prototype />);
    tab(/Buyer messages/);
    fireEvent.click(screen.getByRole("radio", { name: "Edit" }));

    const text = screen.getByLabelText("Proof text") as HTMLTextAreaElement;
    fireEvent.change(text, { target: { value: "Hello {buyer_first_name}!" } });
    expect(screen.getAllByText("Edited")).toHaveLength(2);
    expect(screen.getAllByText("Sarah").length).toBeGreaterThan(0);

    text.setSelectionRange(text.value.length, text.value.length);
    fireEvent.click(screen.getByRole("button", { name: "Pet's name" }));
    expect(text.value).toBe("Hello {buyer_first_name}!{subject_name}");

    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(text.value).toMatch(/^Hi \{buyer_first_name\},/);
    expect(screen.queryAllByText("Edited")).toHaveLength(0);
  });

  it("warns when two messages share a file", () => {
    render(<Prototype />);
    tab(/Buyer messages/);
    fireEvent.click(screen.getByRole("button", { name: /Revised proof You send a revision/ }));

    fireEvent.click(screen.getByRole("button", { name: /Revised proof common-copy/ }));
    fireEvent.click(screen.getByRole("option", { name: /^Proof Drafted when you send the first proof/ }));

    expect(screen.getByText(/Proof uses this file too; editing it changes both\./)).toBeInTheDocument();
  });
});
