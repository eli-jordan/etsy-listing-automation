import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { useRef } from "react";
import { useIsPhone } from "./usePhone";
import { usePullToRefresh } from "./usePullToRefresh";

/** The pull-down spinner above a phone page (usePullToRefresh.ts). Nothing on
 * the desktop, where a page reloads when its window regains focus. */
export function PullToRefresh({
  enabled,
  onRefresh,
}: {
  enabled: boolean;
  onRefresh: () => Promise<unknown>;
}) {
  const isPhone = useIsPhone();
  const indicator = useRef<HTMLDivElement>(null);
  usePullToRefresh(indicator, { enabled: isPhone && enabled, onRefresh });
  if (!isPhone) return null;
  return (
    <div ref={indicator} className="pull-refresh" aria-hidden="true">
      <ArrowClockwiseIcon size={20} weight="bold" />
    </div>
  );
}
