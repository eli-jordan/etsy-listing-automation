/* eslint-disable react-refresh/only-export-components -- throwaway prototype, never merged */
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { client } from "../api/client";
import { orderImageUrl, orderPath, type CustomOrderPage } from "../api/orders";
import { ZoomImage } from "../components/ZoomImage";
import { useNow } from "../hooks/useNow";
import { buyerPhoto, modelName, relativeDay } from "../pages/orders/orderText";
import { EtsyHandOffButton } from "../pages/orders/EtsyHandOffButton";
import { useEtsyHandOff } from "../pages/orders/etsyHandOff";
import { mockupOf, versionFile } from "../pages/orders/versionUrls";
import type { OpenTool } from "../pages/orders/useOrderPage";
import { useReceiptAction } from "../pages/orders/useOrderPage";

/** An order waiting for a pick between fresh versions. */
export const picking = (page: CustomOrderPage) =>
  page.custom.order.status === "proof_ready" && page.custom.order.versions.length > 1;

/** Every version on the shirt at one size, the buyer's photo beside them, and one button. */
export function ProofPick({ page, onTool }: { page: CustomOrderPage; onTool: OpenTool }) {
  const { order, presentation, questions } = page.custom;
  const { run, busy } = useReceiptAction(order.receipt);
  const now = useNow();
  const labels = presentation.version_labels;
  const { primary, secondary } = page.next_step;
  const chosen = labels[order.current_version ?? ""] ?? "the pick";
  const sending = useEtsyHandOff(
    {
      part: "custom",
      receipt: page.receipt,
      message: primary?.message,
      label: `Send ${chosen} to ${order.buyer_first_name}`,
    },
    { conversation: page.conversation_id, step: page.next_step.title },
  );
  const photo = buyerPhoto(order);
  const pick = (version: string) =>
    version !== order.current_version &&
    void run(() =>
      client.POST("/api/orders/{receipt}/current-version", {
        ...orderPath(order.receipt),
        body: { version },
      }),
    );
  return (
    <section className="px-pick" aria-label="Pick the design">
      <div className="px-pick__buyer">
        {photo && (
          <img src={orderImageUrl(order.receipt, photo, "editor")} alt="The buyer's photo" />
        )}
        <div>
          <b>
            {questions
              .filter((q) => q.type !== "photo")
              .map((q) => order.answers[q.id])
              .join(", ")}{" "}
            for {order.buyer_first_name}
          </b>
          <span>
            {order.variant.colour} {order.variant.size}
            {order.ship_by && <> · ships {relativeDay(order.ship_by, now).toLowerCase()}</>}
          </span>
        </div>
      </div>
      <div className="px-pick__cards" role="radiogroup" aria-label="Versions">
        {order.versions.map((version, i) => {
          const on = version.id === order.current_version;
          const mockup = mockupOf(page, version);
          return (
            <div key={version.id} className={on ? "px-cand is-on" : "px-cand"}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy}
                onClick={() => pick(version.id)}
              >
                {mockup && <img src={mockup} alt={`${labels[version.id]} on the shirt`} />}
                <span className="px-cand__tick" aria-hidden="true">
                  {on ? <CheckIcon weight="bold" /> : String.fromCharCode(65 + i)}
                </span>
              </button>
              <span className="px-cand__art">
                <ZoomImage
                  full={versionFile(order, version)}
                  preview={versionFile(order, version, "editor")}
                  label={`${labels[version.id]} artwork`}
                >
                  <img src={versionFile(order, version, "thumbnail")} alt="" />
                </ZoomImage>
              </span>
              <p>
                <b>{labels[version.id]}</b> <small>{modelName(version.model)}</small>
                {version.warning ? (
                  <span className="px-cand__warn">
                    <WarningIcon weight="fill" /> {version.warning}
                  </span>
                ) : (
                  <span className="px-cand__ok">
                    <CheckIcon weight="bold" /> Passed every check
                  </span>
                )}
              </p>
            </div>
          );
        })}
      </div>
      <div className="px-pick__bar">
        <EtsyHandOffButton sending={sending} className="btn btn-primary" />
        {secondary.map((tool) => (
          <button
            key={tool.label}
            type="button"
            className="btn btn-ghost"
            onClick={() => onTool(tool.tool)}
          >
            {tool.label}
          </button>
        ))}
      </div>
    </section>
  );
}
