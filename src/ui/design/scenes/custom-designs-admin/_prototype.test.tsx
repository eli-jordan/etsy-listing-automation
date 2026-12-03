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
});
