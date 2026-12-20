// PROTOTYPE (throwaway): the Pinterest pin review's fake week, copied from the design
// fixtures in design/components/_pinterestData.ts (src may not import from design/). The
// art-*.webp files are small copies of the listings' print files, mock-*.jpg are the listings'
// own mockup renders, and model-*, desk-* and flatlay-* are fakes of AI scenes: the print pasted
// onto the two AI scenes the design frames had.
import artCluster from "./assets/art-cluster.webp";
import artFabulous from "./assets/art-fabulous.webp";
import artFarOut from "./assets/art-far-out.webp";
import artKaboom from "./assets/art-kaboom.webp";
import artLive from "./assets/art-live.webp";
import artMidnight from "./assets/art-midnight-kiss.webp";
import artStarry from "./assets/art-starry.webp";
import artWild from "./assets/art-wildstyle.webp";
import deskFabulous from "./assets/desk-fabulous.jpg";
import deskFarOut from "./assets/desk-far-out.jpg";
import deskKaboom from "./assets/desk-kaboom.jpg";
import deskLive from "./assets/desk-live.jpg";
import deskMidnight from "./assets/desk-midnight-kiss.jpg";
import deskStarry from "./assets/desk-starry.jpg";
import deskWild from "./assets/desk-wildstyle.jpg";
import fab1 from "./assets/fab-1.jpg";
import fab2 from "./assets/fab-2.jpg";
import fab3 from "./assets/fab-3.jpg";
import fabBag from "./assets/fab-bag.jpg";
import farout from "./assets/farout-kitchen.jpg";
import flatCluster from "./assets/flatlay-cluster.jpg";
import flatFabulous from "./assets/flatlay-fabulous.jpg";
import flatFarOut from "./assets/flatlay-far-out.jpg";
import flatKaboom from "./assets/flatlay-kaboom.jpg";
import flatLive from "./assets/flatlay-live.jpg";
import flatMidnight from "./assets/flatlay-midnight-kiss.jpg";
import flatWild from "./assets/flatlay-wildstyle.jpg";
import kaboom from "./assets/kaboom-tattoos.jpg";
import liveHat from "./assets/live-hat.jpg";
import mkChampagne from "./assets/mk-champagne.jpg";
import mkElevator from "./assets/mk-elevator.jpg";
import mockCluster1 from "./assets/mock-cluster-1.jpg";
import mockCluster2 from "./assets/mock-cluster-2.jpg";
import mockFarOut1 from "./assets/mock-farout-1.jpg";
import mockFarOut2 from "./assets/mock-farout-2.jpg";
import mockKaboom1 from "./assets/mock-kaboom-1.jpg";
import mockKaboom2 from "./assets/mock-kaboom-2.jpg";
import mockLive1 from "./assets/mock-live-1.jpg";
import mockLive2 from "./assets/mock-live-2.jpg";
import mockStarry1 from "./assets/mock-starry-1.jpg";
import mockStarry2 from "./assets/mock-starry-2.jpg";
import mockWild1 from "./assets/mock-wild-1.jpg";
import mockWild2 from "./assets/mock-wild-2.jpg";
import modelCluster from "./assets/model-cluster.jpg";
import modelFabulous from "./assets/model-fabulous.jpg";
import modelFarOut from "./assets/model-far-out.jpg";
import modelKaboom from "./assets/model-kaboom.jpg";
import modelLive from "./assets/model-live.jpg";
import modelMidnight from "./assets/model-midnight-kiss.jpg";
import modelWild from "./assets/model-wildstyle.jpg";
import desk from "./assets/scene-2.jpg";
import flatlay from "./assets/scene-flatlay.jpg";
import rooftop from "./assets/scene-rooftop.jpg";
import logo from "./assets/shop-logo.jpg";
import starryFence from "./assets/starry-fence.jpg";
import starrySlideshow from "./assets/starry-slideshow.mp4";
import videoPoster from "./assets/video-poster.jpg";
import wild from "./assets/wild-folded.jpg";

export { logo, liveHat, starryFence, mkElevator };

export type PinType = "app" | "scene" | "video";
export type Reason = "seasonal" | "new" | "best";
export type PinStatus = "pending" | "approved" | "skipped" | "scheduled" | "posted" | "failed";

/** The four photo patterns from the research (no text on any of them), plus the slideshow. */
export type Pattern = "model" | "flatlay" | "mockup" | "artwork" | "video";

export const PATTERN_LABEL: Record<Pattern, string> = {
  model: "Model shot",
  flatlay: "Flat lay",
  mockup: "Plain mockup",
  artwork: "Artwork alone",
  video: "Slideshow",
};

/** Model shots and flat lays are AI scenes (Kittl); a mockup crop or the art on a colour is
 * made by the app. */
export const patternType = (pattern: Pattern): PinType => {
  if (pattern === "video") return "video";
  return pattern === "model" || pattern === "flatlay" ? "scene" : "app";
};

export type Colour = { name: string; hex: string };

const C = {
  black: { name: "Black", hex: "#262626" },
  navy: { name: "Navy", hex: "#2c3550" },
  crimson: { name: "Crimson", hex: "#8a2c36" },
  moss: { name: "Moss", hex: "#5f6b4a" },
  pepper: { name: "Pepper", hex: "#4f4e4b" },
  blueJean: { name: "Blue Jean", hex: "#5f7c99" },
  espresso: { name: "Espresso", hex: "#4a3328" },
  graphite: { name: "Graphite", hex: "#3d3e41" },
  blueSpruce: { name: "Blue Spruce", hex: "#3f5b56" },
  butter: { name: "Butter", hex: "#f2dc8c" },
  ivory: { name: "Ivory", hex: "#eee6d3" },
  grey: { name: "Grey", hex: "#a5a5a2" },
} satisfies Record<string, Colour>;

/** What "Change image" can pick from, per listing: its own mockup photos, its print file and
 * shirt colours, and the (fake) AI scenes Kittl would make. */
export type Media = {
  mockups: string[];
  model: string[];
  flatlay: string[];
  art: string;
  colours: Colour[];
  /** The listing's slideshow video, when it has one; other video pins play their slides. */
  video?: string;
};

export const MEDIA: Record<string, Media> = {
  midnight: {
    mockups: [mkChampagne, mkElevator],
    model: [modelMidnight, deskMidnight],
    flatlay: [flatMidnight],
    art: artMidnight,
    colours: [C.navy, C.black, C.crimson, C.moss],
  },
  fabulous: {
    mockups: [fabBag, fab1, fab2, fab3],
    model: [modelFabulous, deskFabulous],
    flatlay: [flatFabulous],
    art: artFabulous,
    colours: [C.black, C.pepper, C.crimson, C.blueJean],
  },
  kaboom: {
    mockups: [kaboom, mockKaboom1, mockKaboom2],
    model: [modelKaboom, deskKaboom],
    flatlay: [flatKaboom],
    art: artKaboom,
    colours: [C.butter, C.ivory, C.moss, C.navy],
  },
  starry: {
    mockups: [starryFence, mockStarry1, mockStarry2],
    model: [rooftop, deskStarry],
    flatlay: [flatlay],
    art: artStarry,
    colours: [C.navy, C.black, C.blueJean, C.crimson],
    video: starrySlideshow,
  },
  wild: {
    mockups: [wild, mockWild1, mockWild2],
    model: [modelWild, deskWild],
    flatlay: [flatWild],
    art: artWild,
    colours: [C.black, C.graphite, C.blueSpruce, C.pepper],
  },
  farout: {
    mockups: [farout, mockFarOut1, mockFarOut2],
    model: [modelFarOut, deskFarOut],
    flatlay: [flatFarOut],
    art: artFarOut,
    colours: [C.espresso, C.blueSpruce, C.ivory, C.black],
  },
  cluster: {
    mockups: [mockCluster1, mockCluster2],
    model: [desk, modelCluster],
    flatlay: [flatCluster],
    art: artCluster,
    colours: [C.grey, C.navy, C.pepper, C.black],
  },
  live: {
    mockups: [liveHat, mockLive1, mockLive2],
    model: [modelLive, deskLive],
    flatlay: [flatLive],
    art: artLive,
    colours: [C.navy, C.black, C.butter, C.moss],
  },
};

export type Pin = {
  id: string;
  /** Short day, as a row or tile labels it. */
  day: string;
  date: string;
  time: string;
  type: PinType;
  pattern: Pattern;
  /** The key into MEDIA. */
  media: string;
  image: string;
  /** A video's other slides, after `image`. */
  slides?: string[];
  listing: string;
  listingTitle: string;
  section: string;
  reason: Reason;
  /** Why, in a few words: "New Years Eve in 3 days". */
  why: string;
  board: string;
  /** The agent found no board that fits and proposes this new one; it's made when the pin posts. */
  newBoard?: boolean;
  titles: string[];
  descriptions: string[];
  /** Which variant is chosen, 0-based. */
  pick: number;
  status: PinStatus;
};

/** Each sample listing's folder in the sim workspace (its `/listings/<slug>` page) and its
 * Etsy listing id. */
const LISTING_LINKS: Record<string, { slug: string; etsyId: number }> = {
  "The Midnight Kiss": { slug: "new-year-2027-the-midnight-kiss", etsyId: 4625814432 },
  "Welcome to Fabulous 2027": {
    slug: "new-year-2027-welcome-to-fabulous-2027",
    etsyId: 4625808115,
  },
  "KA-BOOM New York": { slug: "new-year-2027-new-york-ka-boom", etsyId: 4625797635 },
  "Starry New Year": { slug: "new-year-2027-starry-new-year", etsyId: 4625812958 },
  "2027 Wildstyle": { slug: "new-year-2027-wildstyle-2027", etsyId: 4625809059 },
  "Far Out 2027": { slug: "new-year-2027-far-out-2027", etsyId: 4625801432 },
  "It Works On My Cluster": { slug: "it-works-on-my-cluster", etsyId: 4604984221 },
  "Live At Midnight": { slug: "new-year-2027-live-at-midnight", etsyId: 4625803720 },
};

export function listingLink(listing: string): { slug: string; etsyId: number } {
  return (
    LISTING_LINKS[listing] ?? {
      slug: listing.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      etsyId: 0,
    }
  );
}

export const WEEK = "Dec 28 – Jan 3";
export const POST_TIME = "8:00 pm ET";
export const SECOND_TIME = "12:00 pm ET";

export const TYPE_LABEL: Record<PinType, string> = {
  app: "App-made",
  scene: "AI scene",
  video: "Video",
};
export const REASON_LABEL: Record<Reason, string> = {
  seasonal: "Seasonal",
  new: "New",
  best: "Best seller",
};

/** The seven days of the review week, Monday first. */
export const DAYS = [
  { day: "Mon", date: "Dec 28" },
  { day: "Tue", date: "Dec 29" },
  { day: "Wed", date: "Dec 30" },
  { day: "Thu", date: "Dec 31" },
  { day: "Fri", date: "Jan 1" },
  { day: "Sat", date: "Jan 2" },
  { day: "Sun", date: "Jan 3" },
];

/** The listings in the order the agent would pin them, with the pattern each starts on. Seven
 * of them fill a pin-a-day week (Mon–Sun in this order); fewer a week take the first ones. */
export const PINS: Pin[] = [
  {
    id: "mon",
    day: "Mon",
    date: "Dec 28",
    time: POST_TIME,
    type: "app",
    pattern: "mockup",
    media: "midnight",
    image: mkChampagne,
    listing: "The Midnight Kiss",
    listingTitle: "New Years Eve Shirt, Klimt Shirt, The Midnight Kiss Art Nouveau Parody Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve in 3 days",
    board: "New Years Eve Shirts",
    titles: [
      "The Midnight Kiss: Klimt New Years Eve Shirt",
      "Klimt's The Kiss, Reimagined for NYE Couples",
      "Art Nouveau New Year's Eve Outfit Idea",
      "Neon Klimt Shirt for a New Years Eve Party",
    ],
    descriptions: [
      "A neon line-art take on Klimt's The Kiss, the robe patterned with fireworks, champagne coupes and midnight clocks. Soft Comfort Colors tee for couples and art lovers ringing in 2027.",
      "Gustav Klimt meets the countdown: an embracing couple in glowing gold, pink and cyan under yellow fireworks. A New Years Eve shirt that starts conversations.",
      "Planning a New Year's Eve outfit? This art nouveau tee pairs with sequins or denim, and the neon print pops on black, navy or crimson.",
      "Glowing Klimt parody shirt for the NYE party: The Midnight Kiss in pink-and-yellow neon script on a garment-dyed tee.",
    ],
    pick: 0,
    status: "pending",
  },
  {
    id: "tue",
    day: "Tue",
    date: "Dec 29",
    time: POST_TIME,
    type: "app",
    pattern: "mockup",
    media: "fabulous",
    image: fabBag,
    listing: "Welcome to Fabulous 2027",
    listingTitle: "Las Vegas Shirt, New Years Eve Shirt, Welcome to Fabulous 2027 Neon Sign Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve in 2 days",
    board: "New Years Eve Shirts",
    titles: [
      "Welcome to Fabulous 2027 Vegas NYE Shirt",
      "Las Vegas New Years Eve Trip Outfit",
      "Neon Vegas Sign Tee for New Year 2027",
    ],
    descriptions: [
      "The Welcome to Fabulous Las Vegas sign, rebuilt in neon for 2027. A New Years Eve shirt for the Strip, the group trip or the party at home.",
      "Heading to Vegas for New Year? Matching neon sign tees for the whole group, on soft garment-dyed cotton.",
      "Retro neon Vegas sign shirt counting down to 2027, with fireworks over the desert.",
    ],
    pick: 1,
    status: "pending",
  },
  {
    id: "wed",
    day: "Wed",
    date: "Dec 30",
    time: POST_TIME,
    type: "app",
    pattern: "mockup",
    media: "kaboom",
    image: kaboom,
    listing: "KA-BOOM New York",
    listingTitle: "Statue of Liberty Shirt, New Years Eve Shirt, KA-BOOM Pop Art NYC Fireworks Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve tomorrow",
    board: "New Years Eve Shirts",
    titles: [
      "KA-BOOM: Pop Art NYC New Years Eve Shirt",
      "Retro Comic Statue of Liberty Fireworks Tee",
      "Times Square New Year Outfit, Comic Style",
      "New York New Years Eve Gift Idea",
    ],
    descriptions: [
      "Lady Liberty lights the sky in retro comic style: KA-BOOM fireworks over the New York skyline on a butter-yellow tee.",
      "Pop art Statue of Liberty with comic-book fireworks. A New Years Eve shirt for New Yorkers and anyone watching the ball drop.",
      "Ringing in 2027 in Times Square? This comic-style tee is loud in the best way.",
      "A gift for the New York fan: retro comic fireworks over Manhattan on a Comfort Colors tee.",
    ],
    pick: 0,
    status: "pending",
  },
  {
    id: "thu",
    day: "Thu",
    date: "Dec 31",
    time: POST_TIME,
    type: "video",
    pattern: "video",
    media: "starry",
    image: videoPoster,
    slides: [mockStarry1, mockStarry2, starryFence],
    listing: "Starry New Year",
    listingTitle: "New Years Eve Shirt, Starry Night Shirt, Starry New Year Neon Van Gogh Art Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve today",
    board: "Famous Art Parody Shirts",
    newBoard: true,
    titles: [
      "Starry New Year: Van Gogh NYE Shirt",
      "Neon Starry Night Shirt for New Years Eve",
      "Art Lover's New Year's Eve Outfit",
      "Van Gogh Rooftop Party Tee",
      "Starry Night Gift for Art Lovers",
    ],
    descriptions: [
      "Van Gogh's swirling sky redrawn in neon line art, with Starry New Year in glowing script. For art lovers on the rooftop at midnight.",
      "The Starry Night, lit up for New Years Eve: violet cypress, yellow stars and a crescent moon on a navy tee.",
      "An art history shirt for New Year's Eve that still feels like a party.",
      "Champagne, string lights and a neon Starry Night: the rooftop party tee.",
      "A Starry Night gift that works past midnight: wear it all winter.",
    ],
    pick: 0,
    status: "pending",
  },
  {
    id: "fri",
    day: "Fri",
    date: "Jan 1",
    time: POST_TIME,
    type: "app",
    pattern: "artwork",
    media: "wild",
    image: wild,
    listing: "2027 Wildstyle",
    listingTitle: "New Years Eve Shirt, Graffiti Shirt, 2027 Wildstyle Street Art Tee",
    section: "New Years Eve",
    reason: "new",
    why: "Listed Nov 25, never pinned",
    board: "New Years Eve Shirts",
    titles: [
      "2027 Wildstyle Graffiti New Year Shirt",
      "Neon Spray Paint 2027 Street Art Tee",
      "Hip Hop Graffiti Shirt for New Year 2027",
    ],
    descriptions: [
      "2027 in neon wildstyle letters with spray-paint fireworks. A street art shirt for the new year.",
      "Graffiti lovers, this one's for you: drippy neon 2027 lettering on a garment-dyed black tee.",
      "Old-school hip hop graffiti meets New Year 2027 on a soft Comfort Colors tee.",
    ],
    pick: 0,
    status: "pending",
  },
  {
    id: "sat",
    day: "Sat",
    date: "Jan 2",
    time: POST_TIME,
    type: "app",
    pattern: "mockup",
    media: "farout",
    image: farout,
    listing: "Far Out 2027",
    listingTitle: "Psychedelic Shirt, New Years Eve Shirt, Far Out 2027 Groovy Retro 70s Tee",
    section: "New Years Eve",
    reason: "best",
    why: "Top seller in December",
    board: "New Years Eve Shirts",
    titles: [
      "Far Out 2027: Groovy 70s New Year Shirt",
      "Psychedelic Retro Tee for 2027",
      "Hippie New Year Shirt, 70s Style",
    ],
    descriptions: [
      "Groovy 70s lettering and a psychedelic sunburst: Far Out 2027 on an espresso tee.",
      "A retro psychedelic shirt for the year ahead, in mustard, orange and hot pink.",
      "Peace, love and 2027. A hippie New Year shirt with a sunburst made for the 70s.",
    ],
    pick: 0,
    status: "pending",
  },
  {
    id: "sun",
    day: "Sun",
    date: "Jan 3",
    time: POST_TIME,
    type: "scene",
    pattern: "model",
    media: "cluster",
    image: desk,
    listing: "It Works On My Cluster",
    listingTitle: "Kubernetes Shirt, It Works On My Cluster Funny DevOps Tee, Cloud Engineer Gift",
    section: "Geek Humor",
    reason: "best",
    why: "Most-clicked listing on Etsy",
    board: "Programmer Humor",
    titles: [
      "It Works On My Cluster: Funny Kubernetes Shirt",
      "DevOps Engineer Gift: Kubernetes Humor Tee",
      "Sysadmin Shirt for Cloud Engineers",
      "Funny Kubernetes Tee for the Office",
    ],
    descriptions: [
      "For the engineer whose deploy passed locally: a funny Kubernetes shirt with a very confident pirate.",
      "The DevOps gift that gets it. Kubernetes humor on a soft, garment-dyed tee.",
      "Cloud engineers and sysadmins know the feeling. It works on my cluster.",
      "A Kubernetes tee for stand-up, the on-call week and the office party.",
    ],
    pick: 2,
    status: "pending",
  },
];

/** An eighth listing, for the eighth pin of a busier week. */
export const LIVE_PIN: Pin = {
  id: "live",
  day: "Mon",
  date: "Dec 28",
  time: POST_TIME,
  type: "app",
  pattern: "mockup",
  media: "live",
  image: liveHat,
  listing: "Live At Midnight",
  listingTitle: "New Years Eve Shirt, Live At Midnight Retro Concert Poster Tee",
  section: "New Years Eve",
  reason: "seasonal",
  why: "New Years Eve · never pinned",
  board: "New Years Eve Shirts",
  titles: [
    "Live At Midnight: New Years Eve Party Shirt",
    "Live At Midnight Tee for NYE 2027",
    "Countdown Party Outfit Idea",
  ],
  descriptions: [
    "Live At Midnight in bold concert-poster type, for the countdown and the party after it.",
    "A New Years Eve tee that reads from across the room.",
    "Pair it with sequins or denim: the poster print pops on black.",
  ],
  pick: 0,
  status: "pending",
};

/** Who gets a slot first when the week has fewer than seven: the seasonal pins, best first. */
export const PRIORITY = ["mon", "thu", "wed", "tue", "fri", "sat", "sun", "live"];

export const FAILED_REASON =
  "Pinterest didn't accept the upload: the board New Years Eve Shirts was renamed.";

/** Listings the seller can pull into an empty slot, best fit first. */
export const REPLACEMENTS = [
  { listing: "Live At Midnight", why: "New Years Eve · never pinned", image: liveHat },
  {
    listing: "Starry New Year",
    why: "Posts tonight · again from Jan 28",
    image: starryFence,
    blocked: true,
  },
  {
    listing: "The Midnight Kiss",
    why: "Posted Dec 28 · again from Jan 25",
    image: mkElevator,
    blocked: true,
  },
];

/* — Settings — */

export const SETTINGS = {
  perWeek: 7,
  sceneBudget: 15,
  scenesUsed: 11,
};

/** Posting days for a count a week, as pins per day (Mon first). Seven or fewer spread out;
 * above seven, Fri, Sun, Wed… get a second pin. */
const SPREAD: Record<number, number[]> = {
  1: [2],
  2: [1, 4],
  3: [0, 2, 4],
  4: [0, 2, 4, 6],
  5: [0, 1, 3, 4, 6],
  6: [0, 1, 2, 4, 5, 6],
  7: [0, 1, 2, 3, 4, 5, 6],
};
const SECOND_FIRST = [4, 6, 2, 0, 5, 1, 3];

export function defaultDays(perWeek: number): number[] {
  const days = [0, 0, 0, 0, 0, 0, 0];
  for (const d of SPREAD[Math.min(7, perWeek)] ?? []) days[d] = 1;
  for (const d of SECOND_FIRST.slice(0, Math.max(0, perWeek - 7))) days[d] = 2;
  return days;
}

const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** "Mon, Wed and Fri", "Every day", "Every day, two on Fri and Sun". */
export function describeDays(days: number[]): string {
  const on = DAYS.filter((_, i) => (days[i] ?? 0) > 0).map((d) => d.day);
  const twice = DAYS.filter((_, i) => (days[i] ?? 0) > 1).map((d) => d.day);
  if (on.length === 0) return "No days";
  const base = on.length === 7 ? "Every day" : list(on);
  return twice.length ? `${base}, two on ${list(twice)}` : base;
}

export type Mix = { app: number; scene: number; video: number; videoEveryOther: boolean };

/** The weekly mix scales with the count: about 2 in 7 AI scenes, a video a week from 5 a
 * week (two from 12), every other week below that. */
export function mixFor(perWeek: number): Mix {
  let video = 0;
  if (perWeek >= 12) video = 2;
  else if (perWeek >= 5) video = 1;
  const scene = perWeek <= 1 ? 0 : Math.max(1, Math.round((perWeek * 2) / 7));
  return {
    app: perWeek - scene - video,
    scene,
    video,
    videoEveryOther: perWeek >= 2 && perWeek < 5,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The mix in words: "2 app-made pins and 1 AI scene. …". */
export function describeMix(perWeek: number): string {
  const m = mixFor(perWeek);
  const parts = [plural(m.app, "app-made pin", "app-made pins")];
  if (m.scene) parts.push(plural(m.scene, "AI scene", "AI scenes"));
  if (m.video) parts.push(plural(m.video, "video", "videos"));
  const base = `${list(parts)} a week.`;
  if (m.videoEveryOther)
    return `${base} Every other week a video takes an app-made pin's place; the next is Jan 4–10.`;
  if (!m.video) return `${base} No video at one pin a week.`;
  return base;
}

/** PROTOTYPE: the account's boards as the agent reads them (later from the API). */
export const EXISTING_BOARDS = ["New Years Eve Shirts", "Programmer Humor"];

export type SectionRow = {
  section: string;
  listings: number;
  board: string;
  holiday: string;
  window: string;
  note?: string;
};

export const SECTIONS: SectionRow[] = [
  {
    section: "New Years Eve",
    listings: 17,
    board: "New Years Eve Shirts",
    holiday: "New Year's Eve",
    window: "Dec 1 – Dec 31",
  },
  {
    section: "Valentine's Day",
    listings: 9,
    board: "Valentines Day Shirts",
    holiday: "Valentine's Day",
    window: "Jan 1 – Feb 14",
    note: "9 drafts, none on Etsy yet",
  },
  {
    section: "Black History Month",
    listings: 15,
    board: "Black History Month Shirts",
    holiday: "Black History Month",
    window: "Jan 15 – Feb 28",
  },
  {
    section: "Christmas",
    listings: 24,
    board: "Christmas Shirts",
    holiday: "Christmas",
    window: "Oct 15 – Dec 25",
  },
  {
    section: "Geek Humor",
    listings: 19,
    board: "Funny DevOps Shirts",
    holiday: "None, all year",
    window: "",
  },
  {
    section: "Artistic",
    listings: 32,
    board: "Art Lover Shirts",
    holiday: "None, all year",
    window: "",
  },
];

/* — Pin stats: the mix decision's 8 weeks and the top pins (PinStats.tsx makes the rest). — */

export type Bar = { label: string; clicks: Record<PinType, number>; pins: Record<PinType, number> };

const WEEK_LABELS = [
  "Sep 28",
  "Oct 5",
  "Oct 12",
  "Oct 19",
  "Oct 26",
  "Nov 2",
  "Nov 9",
  "Nov 16",
  "Nov 23",
  "Nov 30",
  "Dec 7",
  "Dec 14",
  "Dec 21",
];
const WEEKLY: Record<PinType, number[]> = {
  app: [2, 1, 3, 2, 4, 3, 5, 4, 8, 9, 12, 14, 17],
  scene: [0, 1, 0, 2, 1, 0, 2, 3, 2, 4, 3, 6, 9],
  video: [0, 1, 1, 0, 1, 1, 1, 2, 1, 3, 2, 2, 4],
};
const bars = (labels: string[], data: Record<PinType, number[]>, pins: Record<PinType, number>) =>
  labels.map((label, i) => ({
    label,
    clicks: { app: data.app[i] ?? 0, scene: data.scene[i] ?? 0, video: data.video[i] ?? 0 },
    pins,
  }));

const weekly = bars(WEEK_LABELS, WEEKLY, { app: 4, scene: 2, video: 1 });

/** The mix decision's own window: the last 8 weeks, whatever range is shown. */
export const DECISION_BARS = weekly.slice(-8);
export const SAMPLE_GOAL = 20;

export const TOP_PINS = [
  {
    title: "Starry New Year slideshow",
    type: "video" as PinType,
    image: videoPoster,
    clicks: 14,
    saves: 41,
    posted: "Nov 30",
  },
  {
    title: "The Midnight Kiss: Klimt NYE Shirt",
    type: "app" as PinType,
    image: mkElevator,
    clicks: 11,
    saves: 37,
    posted: "Nov 27",
  },
  {
    title: "Far Out 2027: Groovy 70s Shirt",
    type: "app" as PinType,
    image: farout,
    clicks: 9,
    saves: 52,
    posted: "Nov 28",
  },
];

/* — Remake: an active Valentine's Day (This Year tab) or a note naming it. — */

/** The Midnight Kiss as a Valentine's pin: Klimt's The Kiss suits both. */
export const VALENTINE_KISS: Partial<Pin> = {
  section: "Valentine's Day",
  why: "Valentine's Day in 7 weeks",
  board: "Valentines Day Shirts",
  titles: [
    "The Kiss, Reimagined: Klimt Valentine's Shirt",
    "Art Lover's Valentine's Day Gift: Neon Klimt Tee",
    "Matching Couples Shirt, Art Nouveau Style",
  ],
  descriptions: [
    "Klimt's The Kiss in glowing neon line art: a Valentine's shirt for art lovers and couples.",
    "A Valentine's gift that isn't another mug: Gustav Klimt's embrace in pink and gold neon.",
    "An art nouveau couples tee for Valentine's dinner, in soft garment-dyed cotton.",
  ],
  pick: 0,
};
