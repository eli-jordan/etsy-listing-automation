import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError, client } from "../../../api/client";
import { fakeApi, ok } from "../../../test/api";
import { ImageSelect } from "./ImageSelect";
import { Pictures } from "./pictures";
import { asPng } from "../svgPng";

vi.mock("../svgPng", () => ({ asPng: vi.fn() }));

afterEach(() => vi.restoreAllMocks());
function open(onChange = vi.fn()) {
  fakeApi()
    .on("GET", "/api/common-media", () => [
      {
        name: "card.png",
        ref: "common-media/card.png",
        file: "common-media/card.png",
        kind: "image",
      },
    ])
    .on("GET", "/api/stickers", () => [
      { src: "stickers/loop arrow.png", label: "loop arrow", uploaded: true },
      { src: "sticker:fluent/crown", label: "crown", uploaded: false },
    ]);
  const view = render(
    <Pictures
      value={{
        context: {
          listing: {
            name: "shirt",
            design: "designs/dog.png",
            questions: [{ id: "photo", fills: "pet", type: "photo", label: "Pet photo" }],
            samples: [
              {
                id: "s1",
                label: "Pug",
                answers: { photo: "listings/shirt/photo.png" },
                proofs: { v1: "listings/shirt/proof.png" },
              },
            ],
          },
        },
      }}
    >
      <ImageSelect label="Picture" value="designs/dog.png" onChange={onChange} />
    </Pictures>,
  );
  return { ...view, onChange };
}

it("picks listing photos, proofs, common media and stickers from a fixed flyout", async () => {
  const user = userEvent.setup();
  const { onChange } = open();
  const trigger = screen.getByRole("button", { name: "Picture: Listing design" });
  await user.click(trigger);
  const popup = screen.getByRole("dialog", { name: "Choose picture" });
  expect(popup).toHaveStyle({ position: "fixed" });
  expect(within(popup).getByRole("button", { name: "Pug · Pet photo" })).toBeVisible();
  expect(within(popup).getByRole("button", { name: "Pug · proof v1" })).toBeVisible();
  await within(popup).findByRole("button", { name: "card.png" });
  await user.click(await within(popup).findByRole("button", { name: "Crown" }));
  expect(onChange).toHaveBeenCalledWith("sticker:fluent/crown");
  expect(trigger).toHaveFocus();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(trigger);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChange).toHaveBeenCalledWith("listings/shirt/proof.png");
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  fireEvent.scroll(document.body);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it.each([false, true])(
  "names affected listings and components before upload collision choice (replace=%s)",
  async (replace) => {
    const user = userEvent.setup();
    const { onChange } = open();
    const refusal = new ApiError(409, "Taken", {
      nameTaken: {
        name: "pet.png",
        suggestion: "pet-2.png",
        usedBy: ["dog-shirt"],
        components: ["Polaroid"],
      },
    });
    const post = vi
      .spyOn(client, "POST")
      .mockRejectedValueOnce(refusal)
      .mockResolvedValue(
        ok({
          name: "pet-2.png",
          ref: "common-media/pet-2.png",
          file: "common-media/pet-2.png",
          kind: "image",
        }),
      );
    await user.click(screen.getByRole("button", { name: "Picture: Listing design" }));
    await user.upload(
      screen.getByLabelText("Upload picture"),
      new File(["png"], "pet.png", { type: "image/png" }),
    );
    expect(await screen.findByText(/dog-shirt/)).toBeVisible();
    expect(screen.getByText(/Polaroid/)).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: replace ? "Replace pet.png" : "Use pet-2.png" }),
    );
    expect(onChange).toHaveBeenCalledWith("common-media/pet-2.png");
    const request = post.mock.calls[1]?.[1] as unknown as {
      body: FormData;
      params: { query: { overwrite: boolean } };
    };
    expect((request.body.get("file") as File).name).toBe(replace ? "pet.png" : "pet-2.png");
    expect(request.params.query.overwrite).toBe(replace);
  },
);

it("offers to upload only the pictures the server takes", async () => {
  const user = userEvent.setup();
  open();
  const post = vi.spyOn(client, "POST");
  await user.click(screen.getByRole("button", { name: "Picture: Listing design" }));
  await user.upload(
    screen.getByLabelText("Upload picture"),
    new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }),
  );
  expect(post).not.toHaveBeenCalled();
});

it("uploads an SVG to the seller's own stickers as a PNG and picks it", async () => {
  const user = userEvent.setup();
  const { onChange } = open();
  const post = vi
    .spyOn(client, "POST")
    .mockResolvedValue(ok({ src: "stickers/star.png", label: "star", uploaded: true }));
  await user.click(screen.getByRole("button", { name: "Picture: Listing design" }));
  const mine = (await screen.findByRole("heading", { name: "My stickers" })).closest("section");
  await within(mine as HTMLElement).findByRole("button", { name: "loop arrow" });
  expect(within(mine as HTMLElement).queryByRole("button", { name: "Crown" })).toBeNull();

  const png = new File(["png"], "star.png", { type: "image/png" });
  vi.mocked(asPng).mockRejectedValueOnce(new Error("star.svg is not a readable SVG"));
  vi.mocked(asPng).mockResolvedValueOnce(png);
  const svg = new File(["<svg/>"], "star.svg", { type: "image/svg+xml" });
  await user.upload(screen.getByLabelText("Upload sticker"), svg);
  expect(await screen.findByText("star.svg is not a readable SVG")).toBeVisible();
  expect(post).not.toHaveBeenCalled();
  await user.upload(screen.getByLabelText("Upload sticker"), svg);

  expect(onChange).toHaveBeenCalledWith("stickers/star.png");
  const [path, request] = post.mock.calls[0] as unknown as [string, { body: FormData }];
  expect(path).toBe("/api/stickers");
  expect(request.body.get("file")).toBe(png);
});

it("names a chosen sticker as the picker and the layers list do", () => {
  render(<ImageSelect label="Icon" value="sticker:fluent/paw_prints" onChange={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Icon: Paw Prints" })).toBeVisible();
});

it("shows a design the listing has stopped printing, from the server's own lookup", () => {
  const context = { listing: { name: "shirt", design: "designs/other.png" } };
  const { container } = render(
    <Pictures value={{ context }}>
      <ImageSelect label="Picture" value="designs/dog.png" onChange={vi.fn()} />
    </Pictures>,
  );
  expect(container.querySelector("img")).toHaveAttribute(
    "src",
    "/api/layer-picture?src=designs%2Fdog.png&listing=shirt&thumbnail=true",
  );
});
