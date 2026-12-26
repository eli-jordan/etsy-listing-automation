// A finished batch, ready to review: ten listings made from one listing template. Photos are the
// blank mockups already in design/assets, recoloured and printed with artwork drawn for this scene.
const files = import.meta.glob("../../assets/batch-review/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;
const url = (file: string) => files[`../../assets/batch-review/${file}.webp`] ?? "";

export type MediaKind = "photo" | "video" | "colour" | "card";
export type Media = {
  id: string;
  kind: MediaKind;
  src: string;
  /** What the picture is, in the seller's words. */
  name: string;
  /** The garment colour it shows; null for the shared cards. */
  colour: string | null;
  /** Where the print sits, as the app already knows from the mockup: centre and width, in %. */
  print?: [x: number, y: number, width: number];
};

export type Setup = { garment: string; pricing: string; description: string };
export type Listing = {
  id: string;
  /** The design's name, for a tooltip or a message. */
  name: string;
  title: string;
  lead: string;
  tags: string[];
  media: Media[];
  setup: Setup;
};

export const BATCH = { label: "Cottage & trail, spring", template: "comfort-tee" };

/** Each choice by its name and the one fact worth checking about it. */
export const CHOICES: Record<string, { name: string; about: string }> = {
  "comfort-colors-1717": { name: "Comfort Colors 1717", about: "S to 3XL" },
  "tee-standard": { name: "Standard tee", about: "$24.99 to $30.99" },
  "tee-launch-sale": { name: "Launch sale", about: "$19.99 to $25.99" },
  "everyday-tee": { name: "Everyday tee", about: "Fit, sizing, shipping and care" },
};

/** What the listing template stamped on every row. */
export const BATCH_SETUP: Setup = {
  garment: "comfort-colors-1717",
  pricing: "tee-standard",
  description: "everyday-tee",
};

const COLOURS: Record<string, string> = {
  ivory: "Ivory",
  bay: "Bay",
  pepper: "Pepper",
  yam: "Yam",
  navy: "True navy",
  butter: "Butter",
  moss: "Moss",
  crimson: "Crimson",
  bluejean: "Blue jean",
  sage: "Sage",
  berry: "Berry",
};
const SCENES: Record<string, string> = {
  sitting: "Man at the airport",
  tiles: "Man by blue tiles",
  tattoos: "Man with tattoos",
  cafe: "Woman at a café",
  elevator: "Woman in an elevator",
  window: "Woman by a window",
  sofa: "Woman with a mug",
  studio: "Woman, oversized fit",
  umbrella: "Hanging under an umbrella",
  fence: "Hanging on a fence",
  folded: "Folded with a hat",
};

const PRINTS: Record<string, [number, number, number]> = {
  sitting: [54, 48, 21],
  tiles: [49, 52, 27],
  tattoos: [50, 43, 31],
  cafe: [52, 42, 27],
  elevator: [52, 47, 28],
  window: [55, 49, 27],
  sofa: [50, 43, 28],
  studio: [50, 47, 29],
  umbrella: [52, 43, 29],
  fence: [49.5, 41, 31],
  folded: [49, 66.5, 43],
};

/** The shop's gallery shape: hero, video, size guide, scenes, info card, then a tile per colour. */
function gallery(design: string, tile: string, colours: string[], scenes: string[]): Media[] {
  const photo = (scene: string, colour: string, kind: MediaKind): Media => ({
    id: `${kind}-${scene}-${colour}`,
    kind,
    src: url(`${design}--${scene}-${colour}`),
    name: SCENES[scene] ?? scene,
    colour: COLOURS[colour] ?? colour,
    print: PRINTS[scene],
  });
  const [hero, ...rest] = colours;
  const shots = scenes.map((s) => s.split(":") as [string, string]);
  return [
    photo(tile, hero, "colour"),
    { id: "video", kind: "video", src: url(`${design}--video`), name: "Video", colour: null },
    { id: "size", kind: "card", src: url("size-guide"), name: "Size guide", colour: null },
    ...shots.map(([s, c]) => photo(s, c, "photo")),
    { id: "info", kind: "card", src: url("info-card"), name: "Info card", colour: null },
    ...rest.map((c) => photo(tile, c, "colour")),
  ];
}

const words = (s: string) => s.split(", ");

export const LISTINGS: Listing[] = [
  {
    id: "moth-and-moon",
    name: "Moth and Moon",
    title: "Moth and Moon Shirt, Celestial Moth Tee, Whimsigoth Comfort Colors T-Shirt, Witchy Nature Gift",
    lead: "This moth and moon shirt is a celestial moth tee for anyone who feels most awake after dark, with a patterned moth under a gold crescent on a soft Comfort Colors shirt.",
    tags: words("moth shirt, moon moth tee, celestial shirt, whimsigoth, witchy shirt, luna moth, moth lover gift, dark cottagecore, comfort colors, insect shirt, mystical tee, nature witch, goblincore"),
    media: gallery("moth-and-moon", "fence", ["pepper", "ivory", "berry", "sage", "navy"], ["cafe:pepper", "elevator:ivory", "studio:berry", "tattoos:navy", "window:sage", "tiles:ivory", "umbrella:pepper"]),
    setup: BATCH_SETUP,
  },
  {
    id: "one-more-chapter",
    name: "One More Chapter",
    title: "One More Chapter Shirt, Book Lover Tee, Bookish Comfort Colors T-Shirt, Librarian and Reader Gift",
    lead: "This one more chapter shirt is a book lover tee for readers who never stop at one, with a stack of books, a steaming mug and flowers on a soft Comfort Colors shirt.",
    tags: words("book lover shirt, one more chapter, bookish shirt, reading shirt, librarian gift, book club shirt, reader gift, bookworm tee, comfort colors, teacher shirt, literary shirt, cozy reading, book tee"),
    media: gallery("one-more-chapter", "folded", ["butter", "ivory", "berry", "bluejean", "moss"], ["sofa:ivory", "window:butter", "elevator:bluejean", "cafe:moss", "studio:berry", "fence:ivory", "umbrella:bluejean"]),
    setup: BATCH_SETUP,
  },
  {
    id: "wildflower-society",
    name: "Wildflower Society",
    title: "Wildflower Society Shirt, Botanical Garden Tee, Cottagecore Comfort Colors T-Shirt, Gardener Gift",
    lead: "This wildflower society shirt is a botanical garden tee for gardeners and field wanderers, with a hand-tied bunch of wildflowers on a soft Comfort Colors shirt.",
    tags: words("wildflower shirt, botanical shirt, cottagecore shirt, gardener gift, flower shirt, garden tee, plant lover, floral t-shirt, comfort colors, nature shirt, boho flower tee, spring shirt, gift for mom"),
    media: gallery("wildflower-society", "fence", ["sage", "ivory", "butter", "berry", "navy"], ["cafe:sage", "sofa:ivory", "elevator:butter", "studio:navy", "window:ivory", "umbrella:berry", "tattoos:sage"]),
    setup: BATCH_SETUP,
  },
  {
    id: "after-rain",
    name: "After Rain",
    title: "After Rain Trail Club Shirt, Retro Mountain Hiking Tee, Comfort Colors T-Shirt, Outdoorsy Nature Lover Gift",
    lead: "This after rain trail club shirt is a retro mountain hiking tee for people who set off while the path is still wet, with a striped sun over snowy peaks on a soft Comfort Colors shirt.",
    tags: words("hiking shirt, mountain shirt, trail club, retro hiking tee, nature lover gift, outdoorsy shirt, camping shirt, national park, comfort colors, adventure shirt, hiker gift, granola girl, forest tee"),
    media: gallery("after-rain", "folded", ["ivory", "bay", "pepper", "yam", "navy", "butter", "moss", "crimson", "bluejean", "sage"], ["tattoos:bay", "cafe:ivory", "umbrella:navy", "elevator:pepper", "fence:butter", "sitting:ivory", "studio:yam"]),
    setup: BATCH_SETUP,
  },
  {
    id: "slow-mornings",
    name: "Slow Mornings",
    title: "Slow Mornings Shirt, Retro Coffee Lover Tee, Cozy Comfort Colors T-Shirt, Weekend Gift for Her",
    lead: "This slow mornings shirt is a retro coffee lover tee for anyone in no hurry, with a steaming cup in front of a rising sun on a soft Comfort Colors shirt.",
    tags: words("coffee shirt, slow mornings, coffee lover gift, retro coffee tee, cozy shirt, weekend shirt, sunshine shirt, coffee t-shirt, comfort colors, brunch shirt, cute coffee tee, barista gift, boho sun shirt"),
    media: gallery("slow-mornings", "folded", ["ivory", "butter", "yam", "moss", "pepper"], ["sofa:butter", "window:ivory", "elevator:moss", "cafe:yam", "sitting:pepper", "fence:butter", "studio:ivory"]),
    setup: BATCH_SETUP,
  },
  {
    id: "mushroom-foragers",
    name: "Mushroom Foragers",
    title: "Mushroom Foragers Club Shirt, Cottagecore Mushroom Tee, Comfort Colors T-Shirt, Mycology Gift",
    lead: "This mushroom foragers club shirt is a cottagecore mushroom tee for people who walk with their eyes on the ground, with three spotted toadstools on a soft Comfort Colors shirt.",
    tags: words("mushroom shirt, foraging shirt, cottagecore shirt, mycology gift, goblincore, toadstool tee, fungi shirt, forest shirt, comfort colors, nature lover, forager gift, mushroom tee, woodland shirt"),
    media: gallery("mushroom-foragers", "fence", ["moss", "ivory", "yam", "butter", "pepper"], ["tattoos:moss", "cafe:ivory", "elevator:butter", "sitting:moss", "studio:pepper", "window:ivory", "umbrella:yam"]),
    setup: BATCH_SETUP,
  },
  {
    id: "lake-days",
    name: "Lake Days",
    title: "Lake Days Shirt, Retro Lake House Tee, Summer Comfort Colors T-Shirt, Boating and Cabin Gift",
    lead: "This lake days shirt is a retro lake house tee for families who stay in the water until dinner, with an orange sun sinking behind the hills on a soft Comfort Colors shirt.",
    tags: words("lake shirt, lake days, lake house shirt, summer shirt, boating shirt, cabin shirt, lake life tee, retro lake tee, comfort colors, family lake trip, sunset shirt, vacation shirt, lake lover gift"),
    media: gallery("lake-days", "folded", ["bluejean", "ivory", "bay", "butter", "navy"], ["umbrella:navy", "tiles:ivory", "tattoos:bluejean", "fence:butter", "cafe:bay", "sitting:ivory", "elevator:butter"]),
    setup: BATCH_SETUP,
  },
  {
    id: "night-hike",
    name: "Night Hike",
    title: "Night Hike Club Shirt, Moonlit Forest Hiking Tee, Comfort Colors T-Shirt, Stargazer Camping Gift",
    lead: "This night hike club shirt is a moonlit forest hiking tee for people who pack a head torch, with a crescent moon over dark pines on a soft Comfort Colors shirt.",
    tags: words("night hike shirt, hiking shirt, moon shirt, camping shirt, stargazer gift, forest shirt, hiker gift, outdoorsy shirt, comfort colors, nature shirt, trail tee, adventure shirt, camp crew shirt"),
    media: gallery("night-hike", "fence", ["navy", "ivory", "moss", "bay", "crimson"], ["sitting:navy", "tattoos:ivory", "umbrella:moss", "cafe:crimson", "tiles:bay", "elevator:navy", "studio:ivory"]),
    setup: BATCH_SETUP,
  },
  {
    id: "plant-person",
    name: "Plant Person",
    title: "Plant Person Shirt, Funny Houseplant Tee, Plant Mom Comfort Colors T-Shirt, Gardening Gift",
    lead: "This plant person shirt is a funny houseplant tee for anyone who talks to the fern, with a smiling potted plant on a soft Comfort Colors shirt.",
    tags: words("plant shirt, plant mom shirt, houseplant tee, plant lover gift, gardening shirt, plant person, plant dad shirt, botanical tee, comfort colors, funny plant shirt, green thumb, succulent shirt, crazy plant lady"),
    media: gallery("plant-person", "folded", ["bay", "ivory", "moss", "butter", "yam"], ["cafe:bay", "window:ivory", "elevator:butter", "studio:moss", "sofa:ivory", "fence:bay", "umbrella:yam"]),
    setup: BATCH_SETUP,
  },
  {
    id: "sourdough-era",
    name: "Sourdough Era",
    title: "In My Sourdough Era Shirt, Bread Baker Tee, Funny Baking Comfort Colors T-Shirt, Sourdough Gift",
    lead: "This in my sourdough era shirt is a bread baker tee for people with a jar in the fridge that has a name, with a scored loaf and wheat on a soft Comfort Colors shirt.",
    tags: words("sourdough shirt, baking shirt, bread baker gift, sourdough era, funny baking tee, baker shirt, bread shirt, sourdough gift, comfort colors, homestead shirt, foodie gift, carb lover, kitchen shirt"),
    media: gallery("sourdough-era", "fence", ["ivory", "butter", "yam", "pepper", "sage"], ["sofa:ivory", "cafe:yam", "window:butter", "elevator:pepper", "studio:ivory", "tattoos:sage", "umbrella:pepper"]),
    // Changed by hand after the batch was made: the one listing that doesn't match.
    setup: { ...BATCH_SETUP, pricing: "tee-launch-sale" },
  },
];

/** Three are done when the seller comes back to the batch. */
export const REVIEWED = ["moth-and-moon", "one-more-chapter", "wildflower-society"];

/** The Plant Person image once its print is moved up and made smaller. */
export const FIXED: Record<string, string> = {
  "plant-person/photo-elevator-butter": url("plant-person--elevator-butter-fixed"),
};

/** A full batch of 25, for the list down the side. */
export const LONG_BATCH: Listing[] = Array.from({ length: 25 }, (_, i) => {
  const l = LISTINGS[(i * 3) % LISTINGS.length];
  return { ...l, id: `${l.id}-${i}`, setup: i === 17 ? { ...BATCH_SETUP, pricing: "tee-launch-sale" } : BATCH_SETUP };
});

export const at = (id: string) => LISTINGS.findIndex((l) => l.id === id);
