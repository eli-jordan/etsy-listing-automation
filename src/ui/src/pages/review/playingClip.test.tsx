import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PlayingClip } from "./parts/PlayingClip";
import type { Picture } from "./parts/usePicture";

const picture: Picture = {
  src: "/clip.mp4",
  key: "clip",
  plain: false,
  failed: false,
  onError: () => {},
  retry: () => {},
};

it("keeps its address while it is on the page, and gives it back as it goes", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue(undefined);
  // Runs every effect, its clean-up and the effect again, as the development server does.
  const { unmount } = render(
    <StrictMode>
      <PlayingClip picture={picture} watch={() => () => {}} label="Clip" aside={false} />
    </StrictMode>,
  );
  await Promise.resolve();
  const clip = screen.getByLabelText("Clip");
  expect(clip).toHaveAttribute("src", "/clip.mp4#t=0.5");
  unmount();
  await Promise.resolve();
  expect(clip).not.toHaveAttribute("src");
});
