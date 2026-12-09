import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ListingSave } from "../../hooks/listingAutosave";
import { SaveMeta } from "./saveMeta";

const said = (save: ListingSave, subject?: "listing-template", phone?: boolean) => {
  render(
    <SaveMeta
      save={save}
      name="tee"
      {...(subject ? { subject } : {})}
      {...(phone ? { phone } : {})}
    />,
  );
  // A failure is announced as an alert, every other state as a status.
  return (screen.queryByRole("alert") ?? screen.getByRole("status")).textContent;
};

describe("what the save line says", () => {
  it.each([
    [{ kind: "unnamed" } as const, "Not saved — double-click the name above to name this listing"],
    /* Since ADR-0043 this state is never about incompleteness -- naming writes the listing,
       and what is missing blocks deploying it instead. What is left is a document that
       contradicts itself, and `field_errors` has already marked the field. */
    [{ kind: "unsaved" } as const, "Not saved — fix the highlighted field and it will be written"],
    [
      {
        kind: "unsaved",
        reason: "media position 1 is the thumbnail and must be an image",
      } as const,
      "Not saved — media position 1 is the thumbnail and must be an image",
    ],
    [
      { kind: "name-taken", name: "take-a-hike" } as const,
      "There is already a listing called “take-a-hike” — pick another name",
    ],
    [
      { kind: "save-failed" } as const,
      "Couldn't save — the edit is kept locally and retries on your next change",
    ],
  ])("says what %o means for a listing", (save, message) => {
    expect(said(save)).toBe(message);
  });

  it("asks a phone to tap the name", () => {
    expect(said({ kind: "unnamed" }, undefined, true)).toBe(
      "Not saved — tap the name above to name this listing",
    );
  });

  /* UI doc §1 and §3: the same save line, about a different file. */
  it.each([
    [{ kind: "unnamed" } as const, "Not saved — name this template to save it"],
    [
      { kind: "name-taken", name: "tee" } as const,
      "There is already a listing template called “tee” — pick another name",
    ],
  ])("says what %o means for a listing template", (save, message) => {
    expect(said(save, "listing-template")).toBe(message);
  });
});

describe("SaveMeta", () => {
  it("says it is saving while a save is in flight", () => {
    render(<SaveMeta save={{ kind: "saving" }} name="take-a-hike" />);
    expect(screen.getByRole("status")).toHaveTextContent("Saving…");
  });

  it.each([
    ["listing", "take-a-hike", "Listing file", "listings/take-a-hike/listing.yaml"],
    ["listing-template", "tee", "Listing template file", "listing-templates/tee/template.yaml"],
  ] as const)(
    "shows a saved-ago chip for a %s, whose card holds the path",
    (subject, name, title, path) => {
      render(
        <SaveMeta
          save={{ kind: "saved", savedAt: Date.now() - 2 * 60_000 }}
          name={name}
          subject={subject}
        />,
      );
      const chip = screen.getByRole("button", { name: /Saved 2 mins ago/ });
      expect(screen.queryByText(path)).toBeNull();
      fireEvent.click(chip);
      expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
      expect(screen.getByText(path)).toBeInTheDocument();
    },
  );
});
