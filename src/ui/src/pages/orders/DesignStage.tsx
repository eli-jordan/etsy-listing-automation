import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import { mockupPreviewUrl, orderDesign } from "../../api/mockupPreviews";
import { orderImageUrl, pickVersion, type OrderPage, type OrderVersion } from "../../api/orders";
import { buyerPhoto, modelName, removedNote, versionLabels } from "./orderText";
import { hasEditPills, workingStep } from "./tools";
import type { OpenTool, OrderActions } from "./useOrderPage";

type Order = OrderPage["order"];

/** interactions, *Design and versions*: the strip picks the proof only at these. */
const PICKING: ReadonlySet<Order["status"]> = new Set(["awaiting_review", "proof_ready"]);

function versionFile(order: Order, version: OrderVersion, size: "file" | "thumbnail" = "file") {
  return orderImageUrl(order.receipt, `versions/${version.id}.png`, size);
}

function Mockup({
  page,
  version,
  label,
}: {
  page: OrderPage;
  version: OrderVersion;
  label: string;
}) {
  const { order } = page;
  const choice = order.mockup ?? page.listing_mockup;
  const [failed, setFailed] = useState<string | null>(null);
  const src =
    choice &&
    mockupPreviewUrl(
      orderDesign(order.receipt, `versions/${version.id}.png`),
      choice.template,
      page.colour_slug,
      choice.position ?? null,
    );
  if (!src) return <p className="ox-stage__none">The listing has no proof mockup yet.</p>;
  if (failed === src)
    return <p className="ox-stage__none">{`No mockup photo in ${order.variant.colour}.`}</p>;
  return (
    <img
      src={src}
      alt={`${label} on the ${order.variant.colour} mockup`}
      onError={() => setFailed(src)}
    />
  );
}

function VersionStrip({
  page,
  act,
  labels,
}: {
  page: OrderPage;
  act: OrderActions;
  labels: Map<string, string>;
}) {
  const { order } = page;
  const canPick = PICKING.has(order.status);
  return (
    <div className="ox-versions" role="radiogroup" aria-label="Versions">
      {order.versions.map((version) => {
        const on = version.id === order.current_version;
        return (
          <button
            key={version.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!canPick && !on}
            className={on ? "ox-version ox-version--on" : "ox-version"}
            onClick={() => on || void act(() => pickVersion(order.receipt, version.id))}
          >
            <img src={versionFile(order, version, "thumbnail")} alt="" />
            <span className="ox-version__label">
              {labels.get(version.id)}
              {version.warning && (
                <WarningIcon weight="fill" className="ox-ico-warn" aria-label="Failed a check" />
              )}
            </span>
            <span className="ox-version__sub">
              {version.role === "sent" ? "Buyer saw this" : modelName(version.model)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function NoDesign({ order }: { order: Order }) {
  const photo = buyerPhoto(order);
  const reason = order.blocked_reason;
  let caption = "The design agent is working on the first versions.";
  if (order.status === "needs_photo")
    caption = `${order.photo_problem ?? "The photo check failed."} Nothing was generated.`;
  else if (reason?.cause === "t3_not_running")
    caption =
      "Nothing generated yet: the design agent couldn't start because T3 Code isn't running.";
  else if (reason) caption = `Nothing generated yet: ${reason.detail}`;
  return (
    <section className="ox-stage" aria-label="Buyer's photo">
      <figure className="ox-stage__fig">
        <div className="ox-photo">
          {photo && <img src={orderImageUrl(order.receipt, photo)} alt="The buyer's photo" />}
        </div>
        <figcaption>
          {order.status !== "generating" && (
            <WarningIcon weight="fill" className="ox-ico-warn" aria-hidden="true" />
          )}{" "}
          {caption}
        </figcaption>
      </figure>
    </section>
  );
}

/** Retention deleted the versions; the print file stays in `print/`. */
function Removed({ note }: { note: string }) {
  return (
    <section className="ox-stage" aria-label="Design">
      <p className="ox-stage__none">
        {note}: the buyer's photo, the designs and the proofs. The print file is kept for reprints.
      </p>
    </section>
  );
}

/** The pill in an image's upper-left corner that opens its tool. */
function EditPill({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="ox-edit" aria-label={label} title={label} onClick={onClick}>
      <PencilSimpleIcon weight="bold" aria-hidden="true" />
      Edit
    </button>
  );
}

/** The current design beside its mockup on the ordered colour, and every version under it.
 * With `onTool`, Edit pills on the design and the mockup open their dialogs; the Design
 * editor shows it `compact`, without them. */
export function DesignStage({
  page,
  act,
  onTool,
  compact = false,
}: {
  page: OrderPage;
  act: OrderActions;
  onTool?: OpenTool;
  compact?: boolean;
}) {
  const { order } = page;
  const removed = removedNote(order);
  if (removed) return <Removed note={removed} />;
  const current = order.versions.find((version) => version.id === order.current_version);
  if (!current) return <NoDesign order={order} />;
  const labels = versionLabels(order);
  const label = labels.get(current.id) ?? current.id;
  const pills = onTool !== undefined && hasEditPills(order) ? onTool : null;
  const working = workingStep(page) !== null;
  return (
    <section className={compact ? "ox-stage ox-stage--compact" : "ox-stage"} aria-label="Design">
      <div className="ox-stage__pair">
        <figure className="ox-stage__fig">
          <div className="ox-stage__art">
            {pills && <EditPill label="Edit design" onClick={() => pills("design")} />}
            <img
              src={versionFile(order, current)}
              alt={label}
              className={working ? "ox-stage__img--busy" : undefined}
            />
            {working && (
              <span className="co-state co-state--busy ox-stage__busy">
                <span className="co-state__dot" aria-hidden="true" />
                Design agent working…
              </span>
            )}
          </div>
          <figcaption>
            <strong>{label}</strong> · {modelName(current.model)}
            {current.role === "approved" && <span className="tag tag-accent-2">Approved</span>}
          </figcaption>
        </figure>
        <figure className="ox-stage__fig">
          <div className="ox-stage__mock">
            {pills && <EditPill label="Edit mockup" onClick={() => pills("mockup")} />}
            <Mockup key={current.id} page={page} version={current} label={label} />
          </div>
          <figcaption>
            {`${order.variant.colour} · ${order.variant.size} · ${order.mockup ? "adjusted for this order" : "listing's mockup"}`}
          </figcaption>
        </figure>
      </div>
      {current.warning && (
        <p className="ox-warn">
          <WarningIcon weight="fill" className="ox-ico-warn" aria-hidden="true" />
          {current.warning}
        </p>
      )}
      {order.versions.length > 1 && <VersionStrip page={page} act={act} labels={labels} />}
    </section>
  );
}
