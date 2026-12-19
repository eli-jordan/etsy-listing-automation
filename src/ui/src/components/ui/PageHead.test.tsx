import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onPhone } from "../../test/touch";
import { BackLink } from "./PageHead";

/** The one back link: a muted crumb on the desktop; pinned on a phone, a round ‹ button. */

afterEach(() => vi.unstubAllGlobals());

function show(node: React.ReactNode) {
  render(<MemoryRouter>{node}</MemoryRouter>);
}

describe("a pinned back link", () => {
  it("is a round ‹ on a phone, named for where it goes", () => {
    onPhone();
    show(<BackLink crumb={{ label: "Listings", to: "/listings" }} pinned />);

    const back = screen.getByRole("link", { name: "Back to Listings" });
    expect(back).toHaveTextContent("");
    expect(back).toHaveAttribute("href", "/listings");
  });

  it("keeps a crumb's own title as its name, and its handler", () => {
    onPhone();
    const onClick = vi.fn();
    show(
      <BackLink crumb={{ label: "Back to batch", title: "Back to batch tees", onClick }} pinned />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Back to batch tees" }));
    expect(onClick).toHaveBeenCalled();
  });

  it("reads its label on the desktop, and when not pinned", () => {
    show(<BackLink crumb={{ label: "Listings", to: "/listings" }} pinned />);
    expect(screen.getByRole("link", { name: "Listings" })).toHaveTextContent("Listings");
  });

  it("reads its label on a phone when not pinned", () => {
    onPhone();
    show(<BackLink crumb={{ label: "All messages", onClick: vi.fn() }} />);
    expect(screen.getByRole("button", { name: "All messages" })).toHaveTextContent("All messages");
  });
});
