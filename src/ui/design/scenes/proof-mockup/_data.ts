// Fake data for the proof mockup directions: the live shop's cc1717 templates (photos from the
// template-labels scene, all ivory), each with a rough print box so a design can sit on it.
import refWestern from "../../assets/custom-orders/ref-western-notext.webp";
import frenchie from "../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp";
import golden from "../../assets/custom-orders/design-western-nb-golden-retriever-v2.webp";
import waffles from "../../assets/custom-orders/design-western-gpt-calico-cat-waffles.webp";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import petGolden from "../../assets/custom-orders/pet-golden-retriever.jpg";
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import folded from "../../assets/template-labels/folded-with-hat-and-leaf.jpg";
import fence from "../../assets/template-labels/hanging-on-fence.jpg";
import umbrella from "../../assets/template-labels/hanging-under-umbrella.jpg";
import manHat from "../../assets/template-labels/man-sitting-with-hat-and-glasses.jpg";
import manTiles from "../../assets/template-labels/man-with-sunglasses-against-blue-tiles.jpg";
import manTattoos from "../../assets/template-labels/man-with-tattoos-standing.jpg";
import flatLay from "../../assets/template-labels/red-shirt-flat-lay.jpg";
import womanTree from "../../assets/template-labels/woman-by-christmas-tree.jpg";
import womanBag from "../../assets/template-labels/woman-holding-a-bag.jpg";
import womanCardigan from "../../assets/template-labels/woman-in-cardigan-by-tree.jpg";
import womanElevator from "../../assets/template-labels/woman-in-elevator.jpg";
import womanSofa from "../../assets/template-labels/woman-on-white-sofa.jpg";
import womanCross from "../../assets/template-labels/woman-sitting-cross-legged.jpg";
import womanMug from "../../assets/template-labels/woman-with-mug-and-blanket.jpg";
import womanOversize from "../../assets/template-labels/woman-with-oversize-fit.jpg";
import womanPeace from "../../assets/template-labels/woman-with-peace-sign-and-mug.jpg";

/** What the proof mockup previews print: a sample proof (the style reference has a solid background). */
export const PREVIEW_DESIGN = frenchie;
export { refWestern };

export type Template = {
  name: string;
  photo: string;
  labels: string[];
  /** Print box as fractions of the photo: left, top, width. Height follows the design. */
  box: [number, number, number];
  /** Colours with a photo, of the listing's eight. */
  colours: number;
};

const t = (name: string, photo: string, labels: string[], box: [number, number, number], colours = 8): Template => ({
  name: `cc1717-${name}`,
  photo,
  labels,
  box,
  colours,
});

export const TEMPLATES: Template[] = [
  t("folded-with-hat-and-leaf", folded, ["garment-only", "flat lay"], [0.28, 0.22, 0.43]),
  t("hanging-on-fence", fence, ["garment-only", "outdoor"], [0.34, 0.17, 0.31]),
  t("hanging-under-umbrella", umbrella, ["garment-only", "outdoor"], [0.36, 0.21, 0.29]),
  t("man-sitting-with-hat-and-glasses", manHat, ["model:male"], [0.36, 0.24, 0.23], 5),
  t("man-with-sunglasses-against-blue-tiles", manTiles, ["model:male"], [0.31, 0.39, 0.31]),
  t("man-with-tattoos-standing", manTattoos, ["model:male"], [0.34, 0.27, 0.31]),
  t("red-shirt-flat-lay", flatLay, ["garment-only", "theme:christmas"], [0.34, 0.27, 0.31], 3),
  t("woman-by-christmas-tree", womanTree, ["model:female", "theme:christmas"], [0.33, 0.30, 0.29]),
  t("woman-holding-a-bag", womanBag, ["model:female"], [0.21, 0.24, 0.31]),
  t("woman-in-cardigan-by-tree", womanCardigan, ["model:female", "theme:christmas"], [0.32, 0.21, 0.31]),
  t("woman-in-elevator", womanElevator, ["model:female"], [0.32, 0.24, 0.31]),
  t("woman-on-white-sofa", womanSofa, ["model:female"], [0.32, 0.24, 0.31]),
  t("woman-sitting-cross-legged", womanCross, ["model:female"], [0.31, 0.24, 0.34]),
  t("woman-with-mug-and-blanket", womanMug, ["model:female"], [0.32, 0.23, 0.31]),
  t("woman-with-oversize-fit", womanOversize, ["model:female"], [0.32, 0.25, 0.34]),
  t("woman-with-peace-sign-and-mug", womanPeace, ["model:female", "theme:christmas"], [0.31, 0.25, 0.34]),
];

export const LABELS = ["garment-only", "model:female", "model:male", "theme:christmas"];

export const COLOURS = ["bay", "crunchberry", "grey", "island-reef", "ivory", "lagoon-blue", "mustard", "white"];

export type Sample = { id: string; label: string; name: string; pet: string; proofs: { model: string; design: string }[] };

export const SAMPLES: Sample[] = [
  { id: "s1", label: "Pug", name: "Chance", pet: petFrenchie, proofs: [{ model: "Nano Banana 2.1", design: frenchie }, { model: "GPT Image 2", design: frenchie }] },
  { id: "s2", label: "Goldie", name: "Biscuit", pet: petGolden, proofs: [{ model: "Nano Banana 2.1", design: golden }, { model: "GPT Image 2", design: golden }] },
  { id: "s3", label: "Waffles", name: "Waffles", pet: petCalico, proofs: [{ model: "Nano Banana 2.1", design: waffles }, { model: "GPT Image 2", design: waffles }] },
];

/** Short name for display: drop the garment prefix. */
export const short = (name: string) => name.replace(/^cc1717-/, "").replace(/-/g, " ");
