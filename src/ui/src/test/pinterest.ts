import type { components } from "../api/schema";
import { fakeApi } from "./api";

type ReviewPin = components["schemas"]["ReviewPin"];
type PinWeekView = components["schemas"]["PinWeekView"];

export const WEEK_ID = "2026-12-28";

/** Slot `n` (1-based) of the fixture week: one a day at 8 pm Eastern from Monday Dec 28. */
export function slotAt(n: number, time = "20:00"): string {
  const day = new Date(Date.UTC(2026, 11, 27 + n));
  return `${day.toISOString().slice(0, 10)}T${time}:00-05:00`;
}

export function reviewPin(over: Partial<ReviewPin> & { id: string }): ReviewPin {
  return {
    week_id: WEEK_ID,
    slot_at: slotAt(1),
    listing_name: "midnight-kiss",
    listing_title: "The Midnight Kiss",
    status: "pending",
    pattern: "mockup",
    source: { mockup: "listings/midnight-kiss/mockups/1.jpg" },
    media: { render: "done", file: "media/1.jpg" },
    media_url: `/api/pinterest/pins/${over.id}/media?v=1`,
    cover_url: null,
    reasons: {
      seasonal: [{ id: "nye", name: "New Years Eve", day: "2026-12-31", days_until: 3 }],
      units_sold: 0,
    },
    title: "The Midnight Kiss: Klimt New Years Eve Shirt",
    description: "A neon line-art take on Klimt's The Kiss.",
    variant_id: "v1",
    board: "New Years Eve Shirts",
    new_board: false,
    link: "https://naturallyinkedstudio.etsy.com/listing/111",
    locked: false,
    history: [],
    stats: [],
    ...over,
  };
}

/** A rendered slideshow pin: its MP4 and its cover. */
export function videoPin(over: Partial<ReviewPin> & { id: string }): ReviewPin {
  return reviewPin({
    pattern: "video",
    source: { slides: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"] },
    media: { render: "done", file: `media/${over.id}.mp4`, cover: `media/${over.id}-cover.jpg` },
    media_url: `/api/pinterest/pins/${over.id}/media?v=1`,
    cover_url: `/api/pinterest/pins/${over.id}/cover?v=1`,
    ...over,
  });
}

/** A ready week with `pins` in the slots their `slot_at` names, `count` slots in all. */
export function pinWeek(
  pins: ReviewPin[],
  over: Partial<PinWeekView> = {},
  count = 7,
): PinWeekView {
  const slots = Array.from({ length: count }, (_, i) => {
    const at = slotAt(i + 1);
    return { slot: i + 1, at, pin: pins.find((p) => p.slot_at === at) ?? null };
  });
  return {
    id: WEEK_ID,
    status: "ready",
    thread_id: "thread-1",
    ready_at: "2026-12-26T09:30:00-05:00",
    timed_out: false,
    needs_you: null,
    slots,
    empty: slots.filter((s) => s.pin === null).length,
    ...over,
  };
}

/** Seven pins to review, one a day, named p1..p7 for Monday..Sunday. */
export function sevenPins(): ReviewPin[] {
  return Array.from({ length: 7 }, (_, i) =>
    reviewPin({
      id: `p${i + 1}`,
      slot_at: slotAt(i + 1),
      listing_name: `listing-${i + 1}`,
      listing_title: `Listing title ${i + 1}`,
      title: `Pin title ${i + 1}`,
      variant_id: `v${i + 1}`,
    }),
  );
}

/** The week before the fixture's, running: r1..r5 posted, Saturday Dec 26's r6 and Sunday's r7
 * scheduled, each as `over` changes it. */
export function runningWeek(
  over: Record<string, Partial<ReviewPin>> = {},
  week: Partial<PinWeekView> = {},
): PinWeekView {
  const slots = Array.from({ length: 7 }, (_, i) => {
    const id = `r${i + 1}`;
    const at = slotAt(i - 6);
    const pin = reviewPin({
      id,
      week_id: "2026-12-21",
      slot_at: at,
      listing_name: `running-${i + 1}`,
      title: `Running pin ${i + 1}`,
      status: i < 5 ? "posted" : "scheduled",
      locked: true,
      ...over[id],
    });
    return { slot: i + 1, at, pin: pin.slot_at === null ? null : pin };
  });
  const empty = slots.filter((s) => s.pin === null).length;
  return { ...pinWeek([]), id: "2026-12-21", status: "running", slots, empty, ...week };
}

/** The fake server holding `week`, or several, the earliest first, and each pin's options with
 * `scenesLeft` of the month's AI scenes. */
export function serveWeek(week: PinWeekView | PinWeekView[], scenesLeft = 11) {
  return fakeApi()
    .on("GET", "/api/pinterest/weeks", () => [week].flat())
    .on("GET", "/api/pinterest/options/{pin}", ({ params }) => ({
      mockups: [
        { path: "listings/a/mockups/1.jpg", url: `/thumb/${params.pin}/1` },
        { path: "listings/a/mockups/2.jpg", url: `/thumb/${params.pin}/2` },
      ],
      colours: [
        { name: "Navy", hex: "#1f2a44" },
        { name: "Black", hex: "#000000" },
      ],
      artwork: true,
      variants: [
        {
          id: "v1",
          title: "The Midnight Kiss: Klimt New Years Eve Shirt",
          description: "A neon line-art take on Klimt's The Kiss.",
          keywords: [],
          created_at: "2026-12-26T09:00:00Z",
        },
        {
          id: "v2",
          title: "Klimt's The Kiss, Reimagined for NYE Couples",
          description: "For couples ringing in 2027.",
          keywords: [],
          created_at: "2026-12-26T09:00:00Z",
        },
      ],
      boards: ["Art Lover Shirts", "New Years Eve Shirts"],
      scenes_left: scenesLeft,
      scenes_renew: "2027-01-01",
    }));
}
