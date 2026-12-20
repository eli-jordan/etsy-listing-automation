import { Doc, Md } from "@marver-design/marver/content";

export const meta = {
  title: "Compare the three directions",
  intent: "notes",
  description: "Side-by-side comparison of A week list, B swipe deck and C board preview: best idea, taps per week, and what to borrow.",
};

export default () => (
  <Doc layout="document">
    <Md>{`
# Weekly pin review: three directions

All three share the same pin card data, the same Settings and Results, and the same rule: **nothing posts until you choose it**. They differ in how you move through the week.

| | **A · Week list** | **B · Swipe deck** | **C · Board preview** |
|---|---|---|---|
| Structure | 7 day rows, sticky Approve-all bar | One pin full screen, swipe or tap | 2-column Pinterest preview, ticked by default |
| Best idea | The whole week and its gaps in one scroll | Every pin gets a real look, at full size | You judge the week as buyers will see it |
| Happy path (all 7 fine) | 2 taps: open push, Approve all | 8 taps: push + 7 swipes (or 2 with "Approve all left") | 2 taps: push, Approve 7 |
| Skip one, swap one wording | 6 taps | 11 taps | 6 taps |
| Risk | Thumbnails are small, so images get less scrutiny | Slow when the week is fine; skip is easy to hit by accident | Opt-out ticks make "approve without looking" the default |
| After approval | Same list with statuses | "Needs you" first, then a sideways strip | Same preview with status pills |
| Desktop | List + side panel | Focus card + arrow keys | 4-column preview + side panel |

**Worth mixing:** C's grid as the landing view, with A's day rows as a "List" toggle; B's arrow-key focus mode on desktop; B's "Needs you" block on top of any after-approval view.

Start at [A · Review](goto:pinterest-a-week/review), [B · Review](goto:pinterest-b-deck/review) or [C · Review](goto:pinterest-c-grid/review). Each direction's first frame is the Saturday push.
`}</Md>
  </Doc>
);
