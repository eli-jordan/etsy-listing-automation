import { Chain, DueLine, Item, People, Picture, RefinedPage, Step } from "./_parts";

export const meta = {
  title: "H · Level",
  viewport: "mobile",
  description: "Round 6: every card on one left edge and one height. Fixed picture, names on one line, flat tints, a plain selector, and the most urgent orders first.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="h"
      head="even"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <strong className="olr-status">{row.label}</strong>
              <Step row={row} />
              <People row={row} />
              <Item row={row} />
            </span>
          </span>
          <Chain row={row} />
          <DueLine row={row} />
        </>
      )}
    />
  );
}
