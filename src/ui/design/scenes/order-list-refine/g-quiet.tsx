import { Adds, Chain, DueLine, Item, People, Picture, RefinedPage } from "./_parts";

export const meta = {
  title: "G · Quiet",
  viewport: "mobile",
  description: "Round 5: the ledger card about a fifth shorter. Colour is kept for what is wrong, orders that are waiting or done step back, and a sentence that repeats its status is dropped.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="g"
      head="capsule"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <strong className="olr-status">{row.label}</strong>
              <Adds row={row} />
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
