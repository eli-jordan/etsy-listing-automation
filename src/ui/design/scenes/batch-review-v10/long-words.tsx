import { at, LISTINGS, REVIEWED } from "./_fixtures";
import { Sheet } from "./_Sheet";

export const meta = {
  title: "The longest words there can be · v10",
  viewport: "laptop",
  description: "Round 10. A title of 139 characters and a long lead: every listing's first image gives them room, so nothing is cut and nothing moves.",
};

const LONG = {
  title: "After Rain Trail Club Shirt, Retro Mountain Hiking Tee, Comfort Colors T-Shirt, Outdoorsy Nature Lover Gift, National Park Camping Crew Tee",
  lead: "This after rain trail club shirt is a retro mountain hiking tee for people who set off while the path is still wet, with a striped sun over snowy peaks and a row of dark pines, printed on a soft, garment-dyed Comfort Colors shirt that feels worn in from the first day.",
};

const START = {
  at: at("after-rain"),
  approved: REVIEWED,
  listings: LISTINGS.map((l) => (l.id === "after-rain" ? { ...l, ...LONG } : l)),
};

export default function Frame() {
  return <Sheet start={START} />;
}
