import { templatePath } from "../api/calibrator";
import { client, dataOf } from "../api/client";
import { useIsPhone } from "../phone/usePhone";
import { keepWhile, useData } from "../shell/query";

export function PositionedListingsNote({
  templateName,
  savedAt,
}: {
  templateName: string;
  savedAt: number | null;
}) {
  const phone = useIsPhone();
  const listings =
    useData({
      queryKey: ["positioned-listings", templateName, savedAt],
      queryFn: () =>
        dataOf(
          client.GET("/api/templates/{name}/positioned-listings", templatePath(templateName)),
        ).catch(() => []),
      placeholderData: keepWhile(["positioned-listings", templateName]),
    }).data ?? [];

  if (listings.length === 0) return null;
  const count = listings.length;
  const names = listings
    .map(({ listing, placements }) =>
      placements.length ? `${listing} (${placements.join(", ")})` : listing,
    )
    .join(", ");
  const them = count === 1 ? "it" : "them";
  const lead = count === 1 ? "1 listing holds its" : `${count} listings hold their`;
  if (phone) {
    return (
      <details className="app__warn app__positions-note app__positions-note--phone" role="note">
        <summary>{`${lead} own position on this template`}</summary>
        <p>
          {names}. Changing the box does not move {them}; the next plan re-checks {them} against the
          position limits.
        </p>
      </details>
    );
  }
  return (
    <p className="app__warn app__positions-note" role="note">
      {count === 1 ? "1 listing holds its" : `${count} listings hold their`} own position on this
      template: {names}. Changing the box does not move {them}; the next plan re-checks {them}{" "}
      against the position limits.
    </p>
  );
}
