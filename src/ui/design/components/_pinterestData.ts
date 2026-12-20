// Fixtures for the Pinterest pin prototypes (board `pinterest-pins`): next week's seven pins,
// shaped like the props the pin card and review screens take. Listing titles, sections and
// mockups are the shop's real New Years Eve and Geek Humor listings, copied into
// design/assets/pinterest-pins/.
import farout from "../assets/pinterest-pins/farout-kitchen.jpg";
import fab1 from "../assets/pinterest-pins/fab-1.jpg";
import fab2 from "../assets/pinterest-pins/fab-2.jpg";
import fab3 from "../assets/pinterest-pins/fab-3.jpg";
import fabBag from "../assets/pinterest-pins/fab-bag.jpg";
import kaboom from "../assets/pinterest-pins/kaboom-tattoos.jpg";
import liveHat from "../assets/pinterest-pins/live-hat.jpg";
import mkChampagne from "../assets/pinterest-pins/mk-champagne.jpg";
import mkElevator from "../assets/pinterest-pins/mk-elevator.jpg";
import desk from "../assets/pinterest-pins/scene-2.jpg";
import flatlay from "../assets/pinterest-pins/scene-flatlay.jpg";
import rooftop from "../assets/pinterest-pins/scene-rooftop.jpg";
import logo from "../assets/pinterest-pins/shop-logo.jpg";
import starryFence from "../assets/pinterest-pins/starry-fence.jpg";
import valFoxes from "../assets/pinterest-pins/val-be-mine-foxes.png";
import valFrogs from "../assets/pinterest-pins/val-kissed-a-lot-of-frogs.png";
import valHeart from "../assets/pinterest-pins/val-stained-glass-heart.png";
import videoPoster from "../assets/pinterest-pins/video-poster.jpg";
import wild from "../assets/pinterest-pins/wild-folded.jpg";

export { logo, valFoxes, valFrogs, valHeart, liveHat, starryFence, flatlay, mkElevator };

export type PinType = "app" | "scene" | "video";
export type Reason = "seasonal" | "new" | "best";
export type PinStatus = "pending" | "approved" | "skipped" | "scheduled" | "posted" | "failed";

export type Pin = {
  id: string;
  /** Short day, as a row or tile labels it. */
  day: string;
  date: string;
  time: string;
  type: PinType;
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
  /** The one bottom line the strip layout prints, five words or fewer. */
  strip: string;
  titles: string[];
  descriptions: string[];
  /** Which variant is chosen, 0-based. */
  pick: number;
  status: PinStatus;
};

export const WEEK = "Dec 28 – Jan 3";
export const WEEK_LONG = "Monday, Dec 28 to Sunday, Jan 3";
export const POST_TIME = "8:00 pm ET";

export const TYPE_LABEL: Record<PinType, string> = { app: "App-made", scene: "AI scene", video: "Video" };
export const REASON_LABEL: Record<Reason, string> = { seasonal: "Seasonal", new: "New", best: "Best seller" };

export const PINS: Pin[] = [
  {
    id: "mon",
    day: "Mon",
    date: "Dec 28",
    time: POST_TIME,
    type: "app",
    image: mkChampagne,
    listing: "The Midnight Kiss",
    listingTitle: "New Years Eve Shirt, Klimt Shirt, The Midnight Kiss Art Nouveau Parody Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve in 3 days",
    board: "New Years Eve Shirts",
    strip: "The Midnight Kiss tee",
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
    type: "video",
    image: fabBag,
    slides: [fab1, fab2, fab3],
    listing: "Welcome to Fabulous 2027",
    listingTitle: "Las Vegas Shirt, New Years Eve Shirt, Welcome to Fabulous 2027 Neon Sign Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve in 2 days",
    board: "New Years Eve Shirts",
    strip: "Vegas New Years Eve",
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
    image: kaboom,
    listing: "KA-BOOM New York",
    listingTitle: "Statue of Liberty Shirt, New Years Eve Shirt, KA-BOOM Pop Art NYC Fireworks Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve tomorrow",
    board: "New Years Eve Shirts",
    strip: "NYC fireworks, comic style",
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
    type: "scene",
    image: rooftop,
    listing: "Starry New Year",
    listingTitle: "New Years Eve Shirt, Starry Night Shirt, Starry New Year Neon Van Gogh Art Tee",
    section: "New Years Eve",
    reason: "seasonal",
    why: "New Years Eve today",
    board: "New Years Eve Shirts",
    strip: "Starry New Year",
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
    image: wild,
    listing: "2027 Wildstyle",
    listingTitle: "New Years Eve Shirt, Graffiti Shirt, 2027 Wildstyle Street Art Tee",
    section: "New Years Eve",
    reason: "new",
    why: "Listed Nov 25, never pinned",
    board: "New Years Eve Shirts",
    strip: "2027 in wildstyle",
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
    image: farout,
    listing: "Far Out 2027",
    listingTitle: "Psychedelic Shirt, New Years Eve Shirt, Far Out 2027 Groovy Retro 70s Tee",
    section: "New Years Eve",
    reason: "best",
    why: "Top seller in December",
    board: "New Years Eve Shirts",
    strip: "Groovy 70s 2027",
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
    image: desk,
    listing: "It Works On My Cluster",
    listingTitle: "Kubernetes Shirt, It Works On My Cluster Funny DevOps Tee, Cloud Engineer Gift",
    section: "Geek Humor",
    reason: "best",
    why: "Most-clicked listing on Etsy",
    board: "Funny DevOps Shirts",
    strip: "It works on my cluster",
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

/** The pending week with nothing chosen yet, as the push opens it. */
export const pendingWeek = (): Pin[] => PINS.map((p) => ({ ...p }));

/** The week after approval, on Thursday morning: two posted, one failed, Saturday skipped. */
export const approvedWeek = (): Pin[] =>
  PINS.map((p) => {
    const status: PinStatus =
      p.id === "mon" || p.id === "tue" ? "posted" : p.id === "wed" ? "failed" : p.id === "sat" ? "skipped" : "scheduled";
    return { ...p, status };
  });

export const FAILED_REASON = "Pinterest didn't accept the upload: the board New Years Eve Shirts was renamed.";

/** Listings the seller can pull into an empty slot, best fit first. */
export const REPLACEMENTS = [
  { listing: "Live At Midnight", why: "New Years Eve · never pinned", image: liveHat },
  { listing: "Starry New Year", why: "Posts tonight · again from Jan 28", image: starryFence, blocked: true },
  { listing: "The Midnight Kiss", why: "Posted Dec 28 · again from Jan 25", image: mkElevator, blocked: true },
];

/* — Settings — */

export const SETTINGS = {
  perDay: 1,
  batchDay: "Saturday",
  batchTime: "9:00 am",
  postTime: "8:00 pm",
  timezone: "US Eastern",
  mix: [
    { type: "app" as PinType, count: 4 },
    { type: "scene" as PinType, count: 2 },
    { type: "video" as PinType, count: 1 },
  ],
  sceneBudget: 15,
  scenesUsed: 11,
};

export type SectionRow = {
  section: string;
  listings: number;
  board: string;
  holiday: string;
  window: string;
  note?: string;
};

export const SECTIONS: SectionRow[] = [
  { section: "New Years Eve", listings: 17, board: "New Years Eve Shirts", holiday: "New Year's Eve", window: "Dec 1 – Dec 31" },
  { section: "Valentine's Day", listings: 9, board: "Valentines Day Shirts", holiday: "Valentine's Day", window: "Jan 1 – Feb 14", note: "9 drafts, none on Etsy yet" },
  { section: "Black History Month", listings: 15, board: "Black History Month Shirts", holiday: "Black History Month", window: "Jan 15 – Feb 28" },
  { section: "Christmas", listings: 24, board: "Christmas Shirts", holiday: "Christmas", window: "Oct 15 – Dec 25" },
  { section: "Geek Humor", listings: 19, board: "Funny DevOps Shirts", holiday: "None, all year", window: "" },
  { section: "Artistic", listings: 32, board: "Art Lover Shirts", holiday: "None, all year", window: "" },
];

/* — Results (eight weeks, Nov 2 to Dec 27; NYE listings joined Nov 25) — */

export const WEEKS = ["Nov 2", "Nov 9", "Nov 16", "Nov 23", "Nov 30", "Dec 7", "Dec 14", "Dec 21"];
export const CLICKS: Record<PinType, number[]> = {
  app: [3, 5, 4, 8, 9, 12, 14, 17],
  scene: [0, 2, 3, 2, 4, 3, 6, 9],
  video: [1, 1, 2, 1, 3, 2, 2, 4],
};
export const TOTALS = { impressions: 18420, saves: 312, clicks: 117 };
export const SAMPLE_GOAL = 20;

export const TOP_PINS = [
  { title: "Starry New Year slideshow", type: "video" as PinType, image: videoPoster, clicks: 14, saves: 41, posted: "Nov 30" },
  { title: "The Midnight Kiss: Klimt NYE Shirt", type: "app" as PinType, image: mkElevator, clicks: 11, saves: 37, posted: "Nov 27" },
  { title: "Far Out 2027: Groovy 70s Shirt", type: "app" as PinType, image: farout, clicks: 9, saves: 52, posted: "Nov 28" },
];
