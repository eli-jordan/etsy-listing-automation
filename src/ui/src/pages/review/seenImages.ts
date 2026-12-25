/** The images that have been on a phone's screen while the review is open, by the address of their
 * picture: one that is changed is another picture, and has to be looked at again. */
export class SeenImages {
  private readonly pictures = new Set<string>();

  has(picture: string) {
    return this.pictures.has(picture);
  }

  add(picture: string) {
    this.pictures.add(picture);
  }
}
