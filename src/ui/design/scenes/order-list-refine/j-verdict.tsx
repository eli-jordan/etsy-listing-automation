import { Chain, Item, Line, People, Picture, RefinedPage, Title, Verdict } from "./_parts";

export const meta = {
  title: "J · Verdict",
  viewport: "mobile",
  description: "Round 8: both dates sit together and early or late runs down the right edge, so lateness is one column to scan. The late order's title is the step to take.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="h olr--i olr--j"
      head="aged"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <Title row={row} />
              <Line row={row} />
              <People row={row} />
              <Item row={row} />
            </span>
          </span>
          <Chain row={row} />
          <Verdict row={row} />
        </>
      )}
    />
  );
}
