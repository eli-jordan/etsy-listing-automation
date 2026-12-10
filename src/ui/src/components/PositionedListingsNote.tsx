import { templatePath } from "../api/calibrator";
import { client, dataOf } from "../api/client";
import { useIsPhone } from "../phone/usePhone";
import { keepWhile, useData } from "../shell/query";
import { WARN } from "./calibratorUi";

/** Above the workbench rather than under one kind's canvas: every kind can have positioned
 * listings (spec, *Recalibration*). */
const NOTE = `mx-0 mt-0 mb-3 rounded-lg bg-surface ${WARN} phone:m-0 phone:text-md phone:wrap-anywhere`;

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
      <details
        className={`${NOTE} [&_p]:mx-0 [&_p]:mt-2 [&_p]:mb-0 [&_summary]:min-h-[24px] [&_summary]:cursor-pointer`}
        role="note"
      >
        <summary>{`${lead} own position on this template`}</summary>
        <p>
          {names}. Changing the box does not move {them}; the next plan re-checks {them} against the
          position limits.
        </p>
      </details>
    );
  }
  return (
    <p className={NOTE} role="note">
      {count === 1 ? "1 listing holds its" : `${count} listings hold their`} own position on this
      template: {names}. Changing the box does not move {them}; the next plan re-checks {them}{" "}
      against the position limits.
    </p>
  );
}
