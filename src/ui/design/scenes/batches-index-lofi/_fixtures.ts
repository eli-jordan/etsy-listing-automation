// Shaped like the API's BatchIndexEntry, plus the counts the Batches page needs
// that the Recent batches list never showed (live listings, the frozen template copy).

/** Derived, never stored (see src/pages/batches/batchIndex.ts). */
export type BatchStatus = "staging" | "drafting" | "in_review" | "complete" | "stopped";

export interface BatchFixture {
  id: string;
  kind: "staging" | "batch";
  label: string;
  listingTemplate: string;
  /** When the batch froze its copy of the listing template. */
  frozenAt: string;
  created: string;
  status: BatchStatus;
  /** Staged designs, or the batch's rows. */
  designs: number;
  /** Rows with a listing now: created and not deleted. */
  listings: number;
  /** AI briefs, market research and SEO drafted. */
  drafted: number;
  reviewed: number;
  /** Listings live on Etsy. */
  live: number;
  failures: number;
  /** Rows Cancel batch left undrafted. */
  undrafted?: number;
  /** A staging session's: seven days after its last edit. */
  keptUntil?: string;
}

export const batches: BatchFixture[] = [
  {
    id: "b-aboriginal-2",
    kind: "batch",
    label: "Aboriginal art · part 2",
    listingTemplate: "everyday-tee",
    frozenAt: "Today 09:10",
    created: "Today 09:10",
    status: "drafting",
    designs: 18,
    listings: 18,
    drafted: 11,
    reviewed: 3,
    live: 0,
    failures: 2,
  },
  {
    id: "b-valentines",
    kind: "batch",
    label: "Valentine's Day 2027",
    listingTemplate: "heavyweight-tee",
    frozenAt: "Today 11:42",
    created: "Today 11:42",
    status: "drafting",
    designs: 9,
    listings: 9,
    drafted: 4,
    reviewed: 0,
    live: 0,
    failures: 0,
  },
  {
    id: "s-hoodies",
    kind: "staging",
    label: "Winter trail hoodies",
    listingTemplate: "trail-hoodie",
    frozenAt: "Yesterday",
    created: "Yesterday",
    status: "staging",
    designs: 6,
    listings: 0,
    drafted: 0,
    reviewed: 0,
    live: 0,
    failures: 0,
    keptUntil: "7 Dec",
  },
  {
    id: "b-aboriginal-1",
    kind: "batch",
    label: "Aboriginal art · part 1",
    listingTemplate: "everyday-tee",
    frozenAt: "30 Nov",
    created: "30 Nov",
    status: "stopped",
    designs: 15,
    listings: 15,
    drafted: 12,
    reviewed: 5,
    live: 0,
    failures: 0,
    undrafted: 3,
  },
  {
    id: "b-bhm",
    kind: "batch",
    label: "Black History Month 2027",
    listingTemplate: "heavyweight-tee",
    frozenAt: "26 Nov",
    created: "26 Nov",
    status: "in_review",
    designs: 14,
    listings: 14,
    drafted: 14,
    reviewed: 9,
    live: 4,
    failures: 0,
  },
  {
    id: "b-nye",
    kind: "batch",
    label: "New Year 2027",
    listingTemplate: "everyday-tee",
    frozenAt: "25 Nov",
    created: "25 Nov",
    status: "complete",
    designs: 21,
    listings: 21,
    drafted: 21,
    reviewed: 21,
    live: 12,
    failures: 0,
  },
  {
    id: "b-christmas",
    kind: "batch",
    label: "Christmas 2026",
    listingTemplate: "heavyweight-tee",
    frozenAt: "7 Nov",
    created: "7 Nov",
    status: "complete",
    designs: 12,
    listings: 12,
    drafted: 12,
    reviewed: 12,
    live: 12,
    failures: 0,
  },
  {
    id: "b-autumn",
    kind: "batch",
    label: "Autumn trail tees",
    listingTemplate: "heavyweight-tee",
    frozenAt: "27 Sep",
    created: "27 Sep",
    status: "complete",
    designs: 8,
    listings: 7,
    drafted: 7,
    reviewed: 7,
    live: 7,
    failures: 0,
  },
];

export interface TemplateFixture {
  name: string;
  garment: string;
  colours: number;
}

export const templates: TemplateFixture[] = [
  { name: "heavyweight-tee", garment: "Comfort Colors 1717", colours: 5 },
  { name: "everyday-tee", garment: "Bella + Canvas 3001", colours: 4 },
  { name: "trail-hoodie", garment: "Gildan 18500", colours: 3 },
];

export const STATUS_LABEL: Record<BatchStatus, string> = {
  staging: "Staging",
  drafting: "Drafting",
  in_review: "In review",
  complete: "Complete",
  stopped: "Stopped",
};

/** One line of progress, the same words the Recent batches list uses. */
export function progressLine(b: BatchFixture): string {
  const reviewed = `${b.reviewed} of ${b.listings} reviewed`;
  switch (b.status) {
    case "staging":
      return `${b.designs} designs, not created yet · kept until ${b.keptUntil}`;
    case "drafting":
      return `${b.drafted} of ${b.listings} drafted · ${reviewed}`;
    case "stopped":
      return `Cancelled with ${b.undrafted} left to draft · ${reviewed}`;
    default:
      return reviewed;
  }
}

/** Rows of the selected batch in direction C's detail pane. */
export interface BatchRowFixture {
  name: string;
  brief: "drafted" | "drafting" | "queued" | "failed";
  note?: string;
  reviewed: boolean;
  listing: "Draft" | "Live";
}

export const selectedRows: BatchRowFixture[] = [
  { name: "rainbow-serpent-dreaming", brief: "drafted", reviewed: true, listing: "Draft" },
  { name: "honey-ant-waterhole", brief: "drafted", reviewed: true, listing: "Draft" },
  { name: "emu-tracks-ochre", brief: "drafted", reviewed: true, listing: "Draft" },
  { name: "saltwater-turtle-dots", brief: "drafted", reviewed: false, listing: "Draft" },
  { name: "kangaroo-dreaming-2", brief: "failed", note: "Market research timed out", reviewed: false, listing: "Draft" },
  { name: "bush-tucker-circles", brief: "failed", note: "SEO step: eRank quota used up", reviewed: false, listing: "Draft" },
  { name: "goanna-night-sky", brief: "drafting", note: "Market research · step 2 of 3", reviewed: false, listing: "Draft" },
];

/** What the Add designs staging frame shows: six PNGs bound for Black History Month 2027. */
export interface StagedDesignFixture {
  file: string;
  name: string;
  clash?: string;
}

export const stagedDesigns: StagedDesignFixture[] = [
  { file: "kente-crown-2.png", name: "kente-crown-2" },
  { file: "juneteenth-sunrise.png", name: "juneteenth-sunrise" },
  { file: "harlem-jazz-poster.png", name: "harlem-jazz-poster" },
  { file: "rhythm-of-the-diaspora.png", name: "rhythm-of-the-diaspora", clash: "Taken by a listing in this batch; it will be saved as rhythm-of-the-diaspora-2" },
  { file: "adinkra-sankofa.png", name: "adinkra-sankofa" },
  { file: "wax-print-heart.png", name: "wax-print-heart" },
];
