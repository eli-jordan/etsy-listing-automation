/** The darkest channel a pixel can have and still be lost on a picture tile's light background. */
const PALE = 200;
const SIZE = 32;

/** Whether almost all of what a picture draws is too light to see on a light tile. A white speech
 * bubble with a dark outline isn't: the outline shows it. */
export function isPale(rgba: ArrayLike<number>): boolean {
  let drawn = 0;
  let visible = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const [red = 0, green = 0, blue = 0, alpha = 0] = [0, 1, 2, 3].map((c) => rgba[i + c]);
    drawn += alpha;
    if (Math.min(red, green, blue) < PALE) visible += alpha;
  }
  return drawn > 0 && visible / drawn < 0.05;
}

/** An `<img>`'s `onLoad`: marks a pale picture `data-pale`, which gives it a dark background. */
export function markPale({ currentTarget: image }: { currentTarget: HTMLImageElement }): void {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  context.drawImage(image, 0, 0, SIZE, SIZE);
  image.toggleAttribute("data-pale", isPale(context.getImageData(0, 0, SIZE, SIZE).data));
}
