import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import { client } from "../api/client";
import { orderPath, type CustomOrderPage } from "../api/orders";
import { ZoomImage } from "../components/ZoomImage";
import { modelName } from "../pages/orders/orderText";
import { useReceiptAction } from "../pages/orders/useOrderPage";
import { mockupOf, versionFile } from "../pages/orders/versionUrls";

/** Round two: every candidate on the shirt at one size, where the design stage shows one. The
 * picked one's picture opens full size, another's picks it. */
export function Candidates({
  page,
  pill,
  onZoom,
}: {
  page: CustomOrderPage;
  pill: (tool: "design" | "mockup") => ReactNode;
  onZoom: () => void;
}) {
  const { order, presentation } = page.custom;
  const { run, busy } = useReceiptAction(order.receipt);
  const labels = presentation.version_labels;
  const pick = (version: string) =>
    void run(() =>
      client.POST("/api/orders/{receipt}/current-version", {
        ...orderPath(order.receipt),
        body: { version },
      }),
    );
  return (
    <div className="px-cands" role="radiogroup" aria-label="Versions">
      {order.versions.map((version) => {
        const on = version.id === order.current_version;
        const label = labels[version.id] ?? version.id;
        return (
          <div key={version.id} className={on ? "px-cand2 is-on" : "px-cand2"}>
            <div className="px-cand2__photo">
              <button
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={on ? `${label}, picked. View full size` : `Pick ${label}`}
                disabled={busy}
                onClick={() => (on ? onZoom() : pick(version.id))}
              >
                <img src={mockupOf(page, version, "editor") ?? ""} alt={`${label} on the shirt`} />
              </button>
              {on && pill("mockup")}
              <span className="px-cand2__tick" aria-hidden="true">
                {on && <CheckIcon weight="bold" />}
              </span>
            </div>
            <div className="px-cand2__foot">
              <span className="px-cand2__art">
                <ZoomImage
                  full={versionFile(order, version)}
                  preview={versionFile(order, version, "editor")}
                  label={`${label} design`}
                >
                  <img src={versionFile(order, version, "thumbnail")} alt="" />
                </ZoomImage>
              </span>
              <span className="px-cand2__name">
                <b>{label}</b>
                <small>{modelName(version.model)}</small>
              </span>
              {on && <span className="px-cand2__edit">{pill("design")}</span>}
            </div>
            {version.warning && (
              <p>
                <WarningIcon weight="fill" aria-hidden="true" /> {version.warning}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
