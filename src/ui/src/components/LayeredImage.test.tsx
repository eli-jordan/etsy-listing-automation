import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { LayeredImage } from "./LayeredImage";

const url = (version: string) =>
  `/api/listings/tee/scene-preview?template=flat&v=${version}&entry=e1&layers=1`;

it("waits until it is near the screen, and shows the plain mockup once the layers fail", () => {
  const { container, rerender } = render(<LayeredImage src={url("1")} />);
  const image = container.querySelector("img") as HTMLImageElement;
  expect(image).toHaveAttribute("loading", "lazy");
  expect(image).toHaveAttribute("src", url("1"));

  fireEvent.error(image);
  expect(image).toHaveAttribute("src", url("1").replace("&layers=1", ""));

  rerender(<LayeredImage src={url("2")} />);
  expect(image).toHaveAttribute("src", url("2"));
});
