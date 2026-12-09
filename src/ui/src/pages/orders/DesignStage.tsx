import { createPortal } from "react-dom";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState, type ReactNode } from "react";
import { mockupPreviewUrl, orderDesign } from "../../api/mockupPreviews";
import { Lightbox, type LightboxItem } from "../../components/Lightbox";
import { ZoomImage } from "../../components/ZoomImage";
import {
  orderImageUrl,
  pickVersion,
  type CustomOrderPage,
  type OrderVersion,
} from "../../api/orders";
import { buyerPhoto, modelName, removedNote } from "./orderText";
import { workingStep } from "./tools";
import type { OpenTool, OrderActions } from "./useOrderPage";

type Order = CustomOrderPage["custom"]["order"];

function versionFile(order: Order, version: OrderVersion, size: "file" | "thumbnail" = "file") {
  return orderImageUrl(order.receipt, `versions/${version.id}.png`, size);
}

/** The version on the order's proof mockup in the ordered colour, at full size; none until
 * the order or its listing has a mockup. */
function mockupOf(page: CustomOrderPage, version: OrderVersion): string | null {
  const { order } = page.custom;
  const choice = order.mockup ?? page.custom.listing_mockup;
  return choice
    ? mockupPreviewUrl(
        orderDesign(order.receipt, `versions/${version.id}.png`),
        choice.template,
        page.custom.colour_slug,
        choice.position ?? null,
      )
    : null;
}

/** An image that opens full size in the Lightbox. */
function Zoom({
  label,
  onOpen,
  children,
}: {
  label: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="ox-zoom"
      aria-label={`View ${label} full size`}
      onClick={onOpen}
    >
      {children}
    </button>
  );
}

function Mockup({
  src,
  colour,
  label,
  onOpen,
}: {
  src: string | null;
  colour: string;
  label: string;
  onOpen: () => void;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src) return <p className="ox-stage__none">The listing has no proof mockup yet.</p>;
  if (failed === src) return <p className="ox-stage__none">{`No mockup photo in ${colour}.`}</p>;
  const alt = `${label} on the ${colour} mockup`;
  return (
    <Zoom label={alt} onOpen={onOpen}>
      <img src={src} alt={alt} onError={() => setFailed(src)} />
    </Zoom>
  );
}

function VersionStrip({
  page,
  act,
  labels,
}: {
  page: CustomOrderPage;
  act: OrderActions;
  labels: Record<string, string>;
}) {
  const { order } = page.custom;
  const canPick = page.custom.presentation.tools.can_pick;
  return (
    <div
      className="flex gap-2 mt-3 flex-wrap phone:[.ox-page--phone_&]:gap-[6px]"
      role="radiogroup"
      aria-label="Versions"
    >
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
              {labels[version.id]}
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
          {photo && (
            <ZoomImage full={orderImageUrl(order.receipt, photo)} label="the buyer's photo" fill>
              <img src={orderImageUrl(order.receipt, photo)} alt="The buyer's photo" />
            </ZoomImage>
          )}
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
 * Either image opens full size in the Lightbox. With `onTool`, Edit pills on the design and
 * the mockup open their dialogs; the Design editor shows it `compact`, without them. */
export function DesignStage({
  page,
  act,
  onTool,
  compact = false,
}: {
  page: CustomOrderPage;
  act: OrderActions;
  onTool?: OpenTool;
  compact?: boolean;
}) {
  const { order } = page.custom;
  const [open, setOpen] = useState<number | null>(null);
  const [actualSize, setActualSize] = useState(false);
  const removed = removedNote(order);
  if (removed) return <Removed note={removed} />;
  const current = order.versions.find((version) => version.id === order.current_version);
  if (!current) return <NoDesign order={order} />;
  const labels = page.custom.presentation.version_labels;
  const label = labels[current.id] ?? current.id;
  const pills = onTool !== undefined && page.custom.presentation.tools.edit_pills ? onTool : null;
  const working = workingStep(page) !== null;
  const mockup = mockupOf(page, current);
  const items: LightboxItem[] = [
    { id: "design", label: `${label} · design`, url: versionFile(order, current) },
    ...(mockup
      ? [{ id: "mockup", label: `${label} · ${order.variant.colour} mockup`, url: mockup }]
      : []),
  ];
  return (
    <section className={compact ? "ox-stage ox-stage--compact" : "ox-stage"} aria-label="Design">
      <div className="grid grid-cols-[1fr_1fr] gap-3 [.ox-stage--compact_&]:gap-2 phone-landscape:[.ox-page--phone_&]:gap-[6px]">
        <figure className="ox-stage__fig">
          <div className="ox-stage__art">
            {pills && <EditPill label="Edit design" onClick={() => pills("design")} />}
            <Zoom label={label} onOpen={() => setOpen(0)}>
              <img
                src={versionFile(order, current)}
                alt={label}
                className={working ? "ox-stage__img--busy" : undefined}
              />
            </Zoom>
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
            <Mockup
              key={current.id}
              src={mockup}
              colour={order.variant.colour}
              label={label}
              onOpen={() => setOpen(1)}
            />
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
      {open !== null &&
        items[open] &&
        createPortal(
          <Lightbox
            items={items}
            index={open}
            actualSize={actualSize}
            onActualSizeChange={setActualSize}
            onIndexChange={setOpen}
            onClose={() => setOpen(null)}
          />,
          document.body,
        )}
    </section>
  );
}
