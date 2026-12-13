// SPIKE, throwaway. The presets the prototype starts with, listing fields, and a few images that
// already use them so "Used on" has something to show.

const el = (props) => ({ rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, visible: true, ...props });
const text = (props) =>
  el({ type: "text", fontWeight: 400, align: "center", lineHeight: 1.1, letterSpacing: 0, arc: 0, shadow: 0, outline: 0, outlineColour: "#ffffff", ...props });
const shape = (props) => el({ type: "shape", stroke: "#ffffff", strokeWidth: 0, cornerRadius: 0, shadow: 0, ...props });

const FLUENT = (name) => `stickers/fluent/${name}.svg`;

export const SEED_PRESETS = [
  {
    id: "polaroid",
    name: "Polaroid",
    category: "polaroid",
    width: 580,
    height: 700,
    elements: [
      shape({ id: "card", shape: "rect", x: 290, y: 350, width: 580, height: 700, fill: "{var.card_colour}", cornerRadius: 6, shadow: 0.7 }),
      el({ id: "photo", type: "image", x: 290, y: 290, width: 520, height: 520, src: "{var.photo}", fit: "cover", focusX: 0.5, focusY: 0.4, cornerRadius: 0, shadow: 0 }),
      text({ id: "caption", x: 290, y: 627, width: 520, text: "{var.caption}", fontFamily: "Gochi Hand", fontSize: 62, fill: "#2b2622" }),
    ],
    variables: [
      { name: "photo", label: "Photo", kind: "image", default: "{listing.sample.first_image}" },
      { name: "caption", label: "Caption", kind: "text", default: "your photo" },
      { name: "card_colour", label: "Card colour", kind: "colour", default: "#fbfaf6" },
    ],
  },
  {
    id: "polaroid-design",
    name: "Polaroid · design",
    category: "polaroid",
    width: 580,
    height: 700,
    elements: [
      shape({ id: "card", shape: "rect", x: 290, y: 350, width: 580, height: 700, fill: "{var.card_colour}", cornerRadius: 6, shadow: 0.7 }),
      shape({ id: "well", shape: "rect", x: 290, y: 290, width: 520, height: 520, fill: "{var.backdrop}" }),
      el({ id: "photo", type: "image", x: 290, y: 290, width: 480, height: 480, src: "{var.picture}", fit: "contain", focusX: 0.5, focusY: 0.5, cornerRadius: 0, shadow: 0 }),
      text({ id: "caption", x: 290, y: 627, width: 520, text: "{var.caption}", fontFamily: "Gochi Hand", fontSize: 62, fill: "#2b2622" }),
    ],
    variables: [
      { name: "picture", label: "Picture", kind: "image", default: "{listing.design}" },
      { name: "caption", label: "Caption", kind: "text", default: "the design" },
      { name: "card_colour", label: "Card colour", kind: "colour", default: "#fbfaf6" },
      { name: "backdrop", label: "Backdrop", kind: "colour", default: "#ece7dc" },
    ],
  },
  {
    id: "round-badge",
    name: "Round badge",
    category: "sticker",
    width: 520,
    height: 520,
    elements: [
      shape({ id: "disc", shape: "ellipse", x: 260, y: 260, width: 500, height: 500, fill: "{var.badge_colour}", stroke: "#ffffff", strokeWidth: 16, shadow: 0.5 }),
      text({ id: "top", x: 260, y: 150, width: 330, text: "{var.top}", fontFamily: "{var.font}", fontSize: 76, fill: "{var.ink}", letterSpacing: 4, arc: 140 }),
      el({ id: "icon", type: "art", x: 260, y: 285, width: 190, height: 190, src: "{var.icon}", rotation: "{var.tilt}", shadow: 0, visible: "{var.show_icon}" }),
      text({ id: "bottom", x: 260, y: 415, width: 260, text: "{var.bottom}", fontFamily: "{var.font}", fontSize: 64, fill: "{var.ink}", letterSpacing: 4, arc: -110 }),
    ],
    variables: [
      { name: "top", label: "Top line", kind: "text", default: "Made for" },
      { name: "bottom", label: "Bottom line", kind: "text", default: "dog people" },
      { name: "badge_colour", label: "Badge colour", kind: "colour", default: "#f2b84b" },
      { name: "ink", label: "Ink", kind: "colour", default: "#3a2312" },
      { name: "font", label: "Font", kind: "font", default: "Bebas Neue" },
      { name: "icon", label: "Icon", kind: "image", default: FLUENT("paw_prints") },
      { name: "tilt", label: "Icon tilt", kind: "number", default: 0 },
      { name: "show_icon", label: "Show icon", kind: "visible", default: true },
    ],
  },
  {
    id: "name-tag",
    name: "Name tag",
    category: "sticker",
    width: 640,
    height: 440,
    elements: [
      shape({ id: "tag", shape: "rect", x: 320, y: 220, width: 620, height: 420, fill: "{var.tag_colour}", cornerRadius: 36, shadow: 0.5 }),
      text({ id: "hello", x: 320, y: 70, width: 560, text: "HELLO", fontFamily: "Archivo Black", fontSize: 76, fill: "#ffffff", letterSpacing: 6 }),
      text({ id: "my-name", x: 320, y: 132, width: 560, text: "my name is", fontFamily: "Montserrat", fontWeight: 700, fontSize: 34, fill: "#ffffff", letterSpacing: 2 }),
      shape({ id: "panel", shape: "rect", x: 320, y: 290, width: 560, height: 190, fill: "#ffffff", cornerRadius: 12 }),
      text({ id: "name", x: 320, y: 290, width: 520, text: "{var.name}", fontFamily: "Permanent Marker", fontSize: 96, fill: "#1f1d1a" }),
    ],
    variables: [
      { name: "name", label: "Name", kind: "text", default: "Rocky" },
      { name: "tag_colour", label: "Tag colour", kind: "colour", default: "#d93a3a" },
    ],
  },
  {
    id: "ribbon",
    name: "Ribbon banner",
    category: "sticker",
    width: 980,
    height: 260,
    elements: [
      shape({ id: "tail-l", shape: "rect", x: 120, y: 160, width: 220, height: 150, fill: "{var.tail_colour}" }),
      shape({ id: "tail-r", shape: "rect", x: 860, y: 160, width: 220, height: 150, fill: "{var.tail_colour}" }),
      shape({ id: "band", shape: "rect", x: 490, y: 115, width: 820, height: 170, fill: "{var.ribbon_colour}", cornerRadius: 8, shadow: 0.45 }),
      text({ id: "label", x: 490, y: 115, width: 760, text: "{var.label}", fontFamily: "Anton", fontSize: 92, fill: "#ffffff", letterSpacing: 3 }),
    ],
    variables: [
      { name: "label", label: "Label", kind: "text", default: "{listing.name}" },
      { name: "ribbon_colour", label: "Ribbon colour", kind: "colour", default: "#2f8577" },
      { name: "tail_colour", label: "Tail colour", kind: "colour", default: "#1f5a52" },
    ],
  },
  {
    id: "speech",
    name: "Speech bubble",
    category: "sticker",
    width: 640,
    height: 470,
    elements: [
      shape({ id: "tail", shape: "rect", x: 170, y: 370, width: 120, height: 120, rotation: 30, fill: "#ffffff", shadow: 0.35 }),
      shape({ id: "bubble", shape: "ellipse", x: 320, y: 205, width: 620, height: 380, fill: "#ffffff", shadow: 0.35 }),
      shape({ id: "tail-cover", shape: "rect", x: 190, y: 335, width: 110, height: 70, rotation: 30, fill: "#ffffff" }),
      text({ id: "says", x: 320, y: 205, width: 500, text: "{var.says}", fontFamily: "Permanent Marker", fontSize: 92, fill: "#1f1d1a" }),
    ],
    variables: [{ name: "says", label: "Says", kind: "text", default: "Woof!" }],
  },
];

/** Listing fields, by listing name: values any image of that listing can reference. */
export const SEED_FIELDS = {
  foo: [
    { name: "tagline", label: "Tagline", kind: "text", value: "Long live {listing.sample.answer.name}" },
    { name: "accent", label: "Accent", kind: "colour", value: "#7a4fd6" },
  ],
};

/** Images that start with overlays (keyed by fixture image key). */
export const SEED_IMAGES = {
  "foo/cc1717-hanging-on-fence-mustard": {
    elements: [
      {
        id: "inst_seed1",
        type: "instance",
        preset: "polaroid",
        x: 1650,
        y: 1560,
        rotation: -6,
        scale: 1,
        values: { caption: "{listing.sample.answer.name}'s photo", photo: "{listing.sample.answer.subject}" },
      },
    ],
  },
  // A new Polaroid with nothing set: its photo is the default {listing.sample.first_image}.
  "foo/cc1717-folded-with-hat-and-leaf-bay": {
    elements: [{ id: "inst_seed_first", type: "instance", preset: "polaroid", x: 1475, y: 1475, rotation: -5, scale: 0.94, values: {} }],
  },
  "artistic-boho-raccoon/cc1717-hanging-on-fence-black": {
    elements: [{ id: "inst_seed2", type: "instance", preset: "round-badge", x: 1700, y: 360, rotation: 8, scale: 0.8, values: { top: "Trash panda", bottom: "approved", show_icon: false } }],
  },
  "artistic-stained-glass-raccoon/cc1717-hanging-on-fence-white": {
    elements: [{ id: "inst_seed3", type: "instance", preset: "polaroid-design", x: 1640, y: 1580, rotation: 5, scale: 1, values: {} }],
  },
  // The parity case for references: a listing field, a sample answer inline, and a badge whose
  // font, icon tilt and colour come from variables set to expressions.
  "foo/cc1717-man-sitting-with-hat-and-glasses-lagoon-blue": {
    elements: [
      text({ id: "text_refs1", x: 1024, y: 250, width: 1500, text: "{listing.field.tagline}", fontFamily: "Pacifico", fontSize: 120, fill: "{listing.field.accent}", outline: 0.4, outlineColour: "#ffffff" }),
      text({ id: "text_refs2", x: 520, y: 1720, width: 700, rotation: -8, text: "Hi {listing.sample.answer.name}!", fontFamily: "Permanent Marker", fontSize: 110, fill: "#1f1d1a" }),
      {
        id: "inst_refs3",
        type: "instance",
        preset: "round-badge",
        x: 1620,
        y: 1600,
        rotation: 6,
        scale: 0.85,
        values: { top: "Royal pet", bottom: "{listing.sample.answer.name}", font: "Permanent Marker", tilt: -24, badge_colour: "{listing.field.accent}", ink: "#ffffff", icon: "stickers/fluent/crown.svg" },
      },
      shape({ id: "shape_star1", shape: "star", x: 246, y: 635, width: 500, height: 500, fill: "{listing.field.accent}", stroke: "#ffffff", strokeWidth: 0 }),
      shape({ id: "shape_line1", shape: "line", x: 1024, y: 396, width: 520, height: 24, stroke: "#1f1d1a", strokeWidth: 14 }),
    ],
  },
};
