// SPIKE, throwaway. The presets the prototype starts with, and a couple of images that already use
// them so "Used on" has something to show.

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
      shape({ id: "card", shape: "rect", x: 290, y: 350, width: 580, height: 700, fill: "#fbfaf6", cornerRadius: 6, shadow: 0.7, bind: { fill: "card_colour" } }),
      el({ id: "photo", type: "image", x: 290, y: 290, width: 520, height: 520, src: null, fit: "cover", focusX: 0.5, focusY: 0.4, cornerRadius: 0, shadow: 0, bind: { src: "photo" } }),
      text({ id: "caption", x: 290, y: 627, width: 520, text: "{{caption}}", fontFamily: "Gochi Hand", fontSize: 62, fill: "#2b2622" }),
    ],
    variables: [
      { name: "photo", label: "Photo", kind: "sample-image", source: "sample.photo" },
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
      shape({ id: "card", shape: "rect", x: 290, y: 350, width: 580, height: 700, fill: "#fbfaf6", cornerRadius: 6, shadow: 0.7, bind: { fill: "card_colour" } }),
      shape({ id: "well", shape: "rect", x: 290, y: 290, width: 520, height: 520, fill: "#ece7dc", bind: { fill: "backdrop" } }),
      el({ id: "photo", type: "image", x: 290, y: 290, width: 480, height: 480, src: null, fit: "contain", focusX: 0.5, focusY: 0.5, cornerRadius: 0, shadow: 0, bind: { src: "picture" } }),
      text({ id: "caption", x: 290, y: 627, width: 520, text: "{{caption}}", fontFamily: "Gochi Hand", fontSize: 62, fill: "#2b2622" }),
    ],
    variables: [
      { name: "picture", label: "Picture", kind: "image", source: "listing.design" },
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
      shape({ id: "disc", shape: "ellipse", x: 260, y: 260, width: 500, height: 500, fill: "#f2b84b", stroke: "#ffffff", strokeWidth: 16, shadow: 0.5, bind: { fill: "badge_colour" } }),
      text({ id: "top", x: 260, y: 150, width: 330, text: "{{top}}", fontFamily: "Bebas Neue", fontSize: 76, fill: "#3a2312", letterSpacing: 4, arc: 140 }),
      el({ id: "icon", type: "art", x: 260, y: 285, width: 190, height: 190, src: FLUENT("paw_prints"), shadow: 0, bind: { visible: "show_icon" } }),
      text({ id: "bottom", x: 260, y: 415, width: 260, text: "{{bottom}}", fontFamily: "Bebas Neue", fontSize: 64, fill: "#3a2312", letterSpacing: 4, arc: -110 }),
    ],
    variables: [
      { name: "top", label: "Top line", kind: "text", default: "Made for" },
      { name: "bottom", label: "Bottom line", kind: "text", default: "dog people" },
      { name: "badge_colour", label: "Badge colour", kind: "colour", default: "#f2b84b" },
      { name: "show_icon", label: "Show paws", kind: "visible", default: true },
    ],
  },
  {
    id: "name-tag",
    name: "Name tag",
    category: "sticker",
    width: 640,
    height: 440,
    elements: [
      shape({ id: "tag", shape: "rect", x: 320, y: 220, width: 620, height: 420, fill: "#d93a3a", cornerRadius: 36, shadow: 0.5, bind: { fill: "tag_colour" } }),
      text({ id: "hello", x: 320, y: 70, width: 560, text: "HELLO", fontFamily: "Archivo Black", fontSize: 76, fill: "#ffffff", letterSpacing: 6 }),
      text({ id: "my-name", x: 320, y: 132, width: 560, text: "my name is", fontFamily: "Montserrat", fontWeight: 700, fontSize: 34, fill: "#ffffff", letterSpacing: 2 }),
      shape({ id: "panel", shape: "rect", x: 320, y: 290, width: 560, height: 190, fill: "#ffffff", cornerRadius: 12 }),
      text({ id: "name", x: 320, y: 290, width: 520, text: "{{name}}", fontFamily: "Permanent Marker", fontSize: 96, fill: "#1f1d1a" }),
    ],
    variables: [
      { name: "name", label: "Name", kind: "text", source: "sample.answer:qmx8xspuy", default: "Rocky" },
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
      shape({ id: "tail-l", shape: "rect", x: 120, y: 160, width: 220, height: 150, fill: "#1f5a52", bind: { fill: "tail_colour" } }),
      shape({ id: "tail-r", shape: "rect", x: 860, y: 160, width: 220, height: 150, fill: "#1f5a52", bind: { fill: "tail_colour" } }),
      shape({ id: "band", shape: "rect", x: 490, y: 115, width: 820, height: 170, fill: "#2f8577", cornerRadius: 8, shadow: 0.45, bind: { fill: "ribbon_colour" } }),
      text({ id: "label", x: 490, y: 115, width: 760, text: "{{label}}", fontFamily: "Anton", fontSize: 92, fill: "#ffffff", letterSpacing: 3 }),
    ],
    variables: [
      { name: "label", label: "Label", kind: "text", source: "listing.shortTitle", default: "New in" },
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
      text({ id: "says", x: 320, y: 205, width: 500, text: "{{says}}", fontFamily: "Permanent Marker", fontSize: 92, fill: "#1f1d1a" }),
    ],
    variables: [{ name: "says", label: "Says", kind: "text", default: "Woof!" }],
  },
];

/** Images that start with overlays (keyed by fixture image key). */
export const SEED_IMAGES = {
  "foo/cc1717-hanging-on-fence-mustard": {
    elements: [{ id: "inst_seed1", type: "instance", preset: "polaroid", x: 1650, y: 1560, rotation: -6, scale: 1, values: { caption: "Chance's photo" } }],
  },
  "artistic-boho-raccoon/cc1717-hanging-on-fence-black": {
    elements: [{ id: "inst_seed2", type: "instance", preset: "round-badge", x: 1700, y: 360, rotation: 8, scale: 0.8, values: { top: "Trash panda", bottom: "approved", show_icon: false } }],
  },
  "artistic-stained-glass-raccoon/cc1717-hanging-on-fence-white": {
    elements: [{ id: "inst_seed3", type: "instance", preset: "polaroid-design", x: 1640, y: 1580, rotation: 5, scale: 1, values: {} }],
  },
};
