import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusal } from "../../test/api";
import { occasion, row, serveYear, yearRows } from "../../test/pinterestYear";
import { renderAt } from "../../test/router";
import { onPhone } from "../../test/touch";
import { PinterestPage } from "./PinterestPage";

function renderYear() {
  return renderAt("/pinterest/year", { "/pinterest/year": <PinterestPage /> });
}

const list = () => screen.findByRole("list", { name: "This year's occasions" });
const rowOf = async (name: string) =>
  within(await list())
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .closest("li") as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 21, 10));
});
afterEach(() => vi.useRealTimers());

describe("This Year", () => {
  it("lists the occasions soonest first across the year end", async () => {
    serveYear();
    renderYear();

    const names = within(await list())
      .getAllByRole("listitem")
      .map((li) => li.querySelector("b")?.textContent);
    expect(names).toEqual(["Christmas", "New Year's Eve", "Valentine's Day", "Mother's Day"]);
    expect(screen.getByRole("tab", { name: "This Year" })).toHaveAttribute("aria-selected", "true");
  });

  it("highlights the active occasions and names them above the list", async () => {
    serveYear();
    renderYear();

    expect(await rowOf("Christmas")).toHaveClass("is-active");
    expect(within(await rowOf("Christmas")).getByText("Active")).toBeInTheDocument();
    expect(await rowOf("Valentine's Day")).not.toHaveClass("is-active");
    expect(screen.getByText("Active now: Christmas, New Year's Eve.")).toBeInTheDocument();
  });

  it("shows each row's date, lead and match count", async () => {
    serveYear();
    renderYear();

    const mothers = await rowOf("Mother's Day");
    expect(
      within(mothers).getByText("2nd Sunday in May · May 9, 2027 · 45 days' lead"),
    ).toBeInTheDocument();
    expect(within(mothers).getByRole("button", { name: "1 listing match" })).toBeInTheDocument();
    const christmas = await rowOf("Christmas");
    expect(within(christmas).getByText("Dec 25 · 60 days' lead")).toBeInTheDocument();
    expect(
      within(christmas).getByRole("button", { name: "35 listings match" }),
    ).toBeInTheDocument();
  });

  it("adds an occasion with a fixed date under an id from its name", async () => {
    const server = serveYear();
    server.on("PUT", "/api/pinterest/occasions/{occasion_id}", () => ({
      revision: "r2",
      occasions: yearRows(),
      sections: [],
    }));
    renderYear();

    fireEvent.click(await screen.findByRole("button", { name: "Add occasion" }));
    const form = await screen.findByRole("dialog", { name: "Add occasion" });
    fireEvent.change(within(form).getByRole("textbox", { name: "Name" }), {
      target: { value: "Pi Day" },
    });
    fireEvent.change(within(form).getByRole("combobox", { name: "Month" }), {
      target: { value: "3" },
    });
    fireEvent.change(within(form).getByRole("spinbutton", { name: "Day" }), {
      target: { value: "14" },
    });
    fireEvent.change(within(form).getByRole("combobox", { name: "Start pinning" }), {
      target: { value: "14" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Christmas" }));
    const word = within(form).getByRole("textbox", { name: "Add a keyword" });
    fireEvent.change(word, { target: { value: "pie" } });
    fireEvent.keyDown(word, { key: "Enter" });
    fireEvent.click(within(form).getByRole("button", { name: "Add" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const put = server.taken.find((t) => t.method === "PUT");
    expect(put?.path).toBe("/api/pinterest/occasions/pi-day");
    expect(put?.headers.get("if-match")).toBe("r1");
    expect(put?.body).toEqual({
      name: "Pi Day",
      rule: { kind: "fixed", month: 3, day: 14 },
      lead_days: 14,
      sections: ["Christmas"],
      keywords: ["pie"],
      always: [],
      never: [],
    });
  });

  it.each([
    [
      "a yearly rule",
      "nth_weekday",
      (form: HTMLElement) => {
        fireEvent.change(within(form).getByRole("combobox", { name: "Which" }), {
          target: { value: "-1" },
        });
        fireEvent.change(within(form).getByRole("combobox", { name: "Weekday" }), {
          target: { value: "mon" },
        });
        fireEvent.change(within(form).getByRole("combobox", { name: "Month" }), {
          target: { value: "5" },
        });
      },
      { kind: "nth_weekday", n: -1, weekday: "mon", month: 5, offset_days: 0 },
    ],
    ["Easter", "easter", () => undefined, { kind: "easter" }],
    [
      "a whole month",
      "month",
      (form: HTMLElement) =>
        fireEvent.change(within(form).getByRole("combobox", { name: "Month" }), {
          target: { value: "2" },
        }),
      { kind: "month", month: 2 },
    ],
  ])("saves %s as the occasion's date", async (_label, kind, fill, rule) => {
    const server = serveYear();
    server.on("PUT", "/api/pinterest/occasions/{occasion_id}", () => ({
      revision: "r2",
      occasions: yearRows(),
      sections: [],
    }));
    renderYear();

    fireEvent.click(
      await within(await rowOf("Mother's Day")).findByRole("button", { name: /^Mother's Day/ }),
    );
    const form = await screen.findByRole("dialog", { name: "Edit Mother's Day" });
    fireEvent.change(within(form).getByRole("combobox", { name: "Date type" }), {
      target: { value: kind },
    });
    fill(form);
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(server.taken.some((t) => t.method === "PUT")).toBe(true));
    const put = server.taken.find((t) => t.method === "PUT");
    expect(put?.path).toBe("/api/pinterest/occasions/mothers-day");
    expect((put?.body as { rule: unknown }).rule).toEqual(rule);
  });

  it("fills the sections and keywords Suggest answers with", async () => {
    const server = serveYear();
    server.on("POST", "/api/pinterest/occasions/suggest", () => ({
      sections: ["Artistic"],
      keywords: ["santa", "xmas"],
    }));
    renderYear();

    fireEvent.click(
      await within(await rowOf("Christmas")).findByRole("button", { name: /^Christmas/ }),
    );
    const form = await screen.findByRole("dialog", { name: "Edit Christmas" });
    fireEvent.click(within(form).getByRole("button", { name: "Suggest sections and keywords" }));

    const keywords = within(form).getByRole("group", { name: "Keywords" });
    await waitFor(() => expect(within(keywords).getByText("santa")).toBeInTheDocument());
    expect(within(keywords).getByText("xmas")).toBeInTheDocument();
    const sections = within(form).getByRole("group", { name: "Shop sections" });
    expect(within(sections).getByRole("button", { name: "Artistic" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(sections).getByRole("button", { name: "Christmas" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(server.taken.find((t) => t.method === "POST")?.body).toEqual({ name: "Christmas" });
  });

  it("deletes an occasion from its form", async () => {
    const server = serveYear();
    server.on("DELETE", "/api/pinterest/occasions/{occasion_id}", () => ({
      revision: "r2",
      occasions: yearRows().filter((r) => r.occasion.id !== "christmas"),
      sections: [],
    }));
    renderYear();

    fireEvent.click(
      await within(await rowOf("Christmas")).findByRole("button", { name: /^Christmas/ }),
    );
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }),
    );

    await waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "This year's occasions" })).queryByText(
          "Christmas",
        ),
      ).not.toBeInTheDocument(),
    );
    const removed = server.taken.find((t) => t.method === "DELETE");
    expect(removed?.path).toBe("/api/pinterest/occasions/christmas");
    expect(removed?.headers.get("if-match")).toBe("r1");
  });

  it("keeps the form open with the refusal as an alert", async () => {
    const server = serveYear();
    server.on("PUT", "/api/pinterest/occasions/{occasion_id}", () =>
      Response.json(
        {
          detail: "pinterest.yaml was not saved",
          field_errors: { "rule.day": "February has no day 30" },
        },
        { status: 422 },
      ),
    );
    renderYear();

    fireEvent.click(
      await within(await rowOf("Christmas")).findByRole("button", { name: /^Christmas/ }),
    );
    const form = await screen.findByRole("dialog", { name: "Edit Christmas" });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));

    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "rule.day: February has no day 30",
    );
  });
});

describe("This Year's matched listings", () => {
  const listings = {
    matches: [
      { name: "santa-tee", title: "Santa Tee", reason: "Keyword santa", thumbnail_url: "/t/santa" },
      { name: "elf-tee", title: "Elf Tee", reason: "Always", thumbnail_url: "/t/elf" },
    ],
    never: [{ name: "grinch-tee", title: "Grinch Tee", thumbnail_url: "/t/grinch" }],
  };
  const christmas = occasion({
    id: "christmas",
    name: "Christmas",
    lead_days: 60,
    always: ["elf-tee"],
    never: ["grinch-tee"],
  });

  function serveMatched() {
    const rows = [
      row(christmas, { start: "2026-10-26", day: "2026-12-25" }, { active: true, matches: 2 }),
    ];
    return serveYear(rows)
      .on("GET", "/api/pinterest/occasions/{occasion_id}/listings", () => listings)
      .on("PUT", "/api/pinterest/occasions/{occasion_id}", () => ({
        revision: "r2",
        occasions: rows,
        sections: [],
      }));
  }

  async function openMatched() {
    fireEvent.click(await screen.findByRole("button", { name: "2 listings match" }));
    return screen.findByRole("dialog", { name: /^Christmas: / });
  }

  const item = (dialog: HTMLElement, title: string) =>
    within(dialog).getByText(title).closest("li") as HTMLElement;

  it("lists the matches with thumbnails and the Never-ed last, struck through", async () => {
    serveMatched();
    renderYear();

    const dialog = await openMatched();
    await within(dialog).findByText("Santa Tee");
    const items = within(within(dialog).getByRole("list")).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining("Santa Tee"),
      expect.stringContaining("Elf Tee"),
      expect.stringContaining("Grinch Tee"),
    ]);
    expect(items[0]?.querySelector("img")).toHaveAttribute("src", "/t/santa");
    expect(within(dialog).getByText("Santa Tee")).toHaveAttribute("title", "Santa Tee");
    expect(within(dialog).getByText("Santa Tee")).toHaveClass("line-clamp-2");
    expect(items[2]).toHaveClass("is-never");
    expect(within(dialog).getByText("Grinch Tee").tagName).toBe("S");
    expect(within(item(dialog, "Elf Tee")).getByRole("button", { name: "Always" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it.each([
    [
      "Always on a match",
      "Santa Tee",
      "Always",
      { always: ["elf-tee", "santa-tee"], never: ["grinch-tee"] },
    ],
    [
      "Never on a match",
      "Santa Tee",
      "Never",
      { always: ["elf-tee"], never: ["grinch-tee", "santa-tee"] },
    ],
    [
      "Never on an Always-ed match",
      "Elf Tee",
      "Never",
      { always: [], never: ["grinch-tee", "elf-tee"] },
    ],
    [
      "Never again on a Never-ed listing",
      "Grinch Tee",
      "Never",
      { always: ["elf-tee"], never: [] },
    ],
  ])("saves %s at once", async (_label, title, button, expected) => {
    const server = serveMatched();
    renderYear();

    const dialog = await openMatched();
    await within(dialog).findByText(title);
    fireEvent.click(within(item(dialog, title)).getByRole("button", { name: button }));

    await waitFor(() => expect(server.taken.some((t) => t.method === "PUT")).toBe(true));
    const body = server.taken.find((t) => t.method === "PUT")?.body as Record<string, unknown>;
    expect({ always: body.always, never: body.never }).toEqual(expected);
  });

  it("shows a refused toggle as an alert", async () => {
    const server = serveMatched();
    server.on("PUT", "/api/pinterest/occasions/{occasion_id}", () =>
      refusal(412, "pinterest.yaml changed since it was read"),
    );
    renderYear();

    const dialog = await openMatched();
    await within(dialog).findByText("Santa Tee");
    fireEvent.click(within(item(dialog, "Santa Tee")).getByRole("button", { name: "Never" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("pinterest.yaml changed");
  });
});

describe("This Year on a phone", () => {
  beforeEach(() => onPhone());
  afterEach(() => vi.unstubAllGlobals());

  it("lists the active occasions, then the rest, one line each with no timeline", async () => {
    serveYear();
    renderYear();

    const names = async (group: string) =>
      within(await screen.findByRole("list", { name: `${group}: occasions` }))
        .getAllByRole("listitem")
        .map((li) => li.querySelector("b")?.textContent);
    expect(await names("Active now")).toEqual(["Christmas", "New Year's Eve"]);
    expect(await names("Coming up")).toEqual(["Valentine's Day", "Mother's Day"]);
    expect(screen.getByRole("button", { name: /^Mother's Day/ })).toHaveTextContent(
      "May 9 · 1 listing",
    );
    expect(screen.queryByRole("list", { name: "This year's occasions" })).not.toBeInTheDocument();
  });

  it("opens an occasion's form from its line, with its listings a tap away", async () => {
    serveYear().on("GET", "/api/pinterest/occasions/{occasion_id}/listings", () => ({
      matches: [],
      never: [],
    }));
    renderYear();

    fireEvent.click(await screen.findByRole("button", { name: /^Christmas/ }));
    const form = await screen.findByRole("dialog", { name: "Edit Christmas" });
    fireEvent.click(within(form).getByRole("button", { name: "35 listings match" }));

    expect(await screen.findByRole("dialog", { name: /^Christmas: / })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Edit Christmas" })).not.toBeInTheDocument();
  });
});
