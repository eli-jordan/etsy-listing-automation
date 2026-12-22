import { createPortal } from "react-dom";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState, type ReactNode } from "react";
import { proto } from "../../proto/flags";
import { Candidates } from "../../proto/Candidates";
import { client } from "../../api/client";
import { Lightbox, type LightboxItem } from "../../components/Lightbox";
import { ZoomImage } from "../../components/ZoomImage";
import { orderImageUrl, orderPath, type CustomOrderPage } from "../../api/orders";
import { buyerPhoto, modelName, removedNote } from "./orderText";
import { mockupOf, type Order, versionFile } from "./versionUrls";
import { workingStep } from "./tools";
import { type OpenTool, useReceiptAction } from "./useOrderPage";
import { ErrorText } from "../../components/ui/ErrorText";
import { OrderStatusTag } from "./OrderStatusTag";
import { CAPTION, FIGURE, WARN_ICON } from "./ui";

const NONE = "p-3 text-center text-sm text-ink-soft";
const STAGE_IMAGE = "relative grid aspect-square place-items-center overflow-hidden rounded-sm";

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
      className="grid h-full w-full cursor-zoom-in place-items-center p-0 [border:0] [background:none] focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-[-2px]"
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
  if (!src) return <p className={NONE}>The listing has no proof mockup yet.</p>;
  if (failed === src) return <p className={NONE}>{`No mockup photo in ${colour}.`}</p>;
  const alt = `${label} on the ${colour} mockup`;
  return (
    <Zoom label={alt} onOpen={onOpen}>
      <img src={src} alt={alt} onError={() => setFailed(src)} />
    </Zoom>
  );
}

/** `compact`: in the Design editor's dialog, out of the order page and its phone spacing. */
function VersionStrip({
  page,
  labels,
  compact,
}: {
  page: CustomOrderPage;
  labels: Record<string, string>;
  compact: boolean;
}) {
  const { order } = page.custom;
  const canPick = page.custom.presentation.tools.can_pick;
  const { run, refusal } = useReceiptAction(order.receipt);
  return (
    <>
      <div
        className={`mt-3 flex flex-wrap gap-2 ${compact ? "" : "phone:gap-[6px]"}`}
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
              className={`grid cursor-pointer grid-cols-[40px_auto] grid-rows-[auto_auto] items-center gap-x-[8px] rounded-md pt-[5px] pr-[10px] pb-[5px] pl-[5px] text-left [color:inherit] [font:inherit] disabled:cursor-default disabled:opacity-[0.55] ${on ? "[background:color-mix(in_srgb,var(--color-accent)_8%,var(--color-neutral-100))] [border:1.5px_solid_var(--color-accent)]" : "[background:var(--color-neutral-100)] [border:1.5px_solid_var(--color-divider)]"}`}
              onClick={() =>
                on ||
                void run(() =>
                  client.POST("/api/orders/{receipt}/current-version", {
                    ...orderPath(order.receipt),
                    body: { version: version.id },
                  }),
                )
              }
            >
              <img
                className="h-[40px] w-[40px] rounded-[3px] bg-neutral-200 object-contain [grid-row:span_2]"
                src={versionFile(order, version, "thumbnail")}
                alt=""
              />
              <span className="text-sm font-semibold">
                {labels[version.id]}
                {version.warning && (
                  <WarningIcon
                    weight="fill"
                    className={`${WARN_ICON} ml-[4px] align-[-2px]`}
                    aria-label="Failed a check"
                  />
                )}
              </span>
              <span className="text-xs text-ink-soft">
                {version.role === "sent" ? "Buyer saw this" : modelName(version.model)}
              </span>
            </button>
          );
        })}
      </div>
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </>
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
    <section aria-label="Buyer's photo">
      <figure className={FIGURE}>
        <div className="relative aspect-[4/3] overflow-hidden rounded-sm bg-neutral-200 [&_img]:block [&_img]:h-full [&_img]:w-full [&_img]:object-cover">
          {photo && (
            <ZoomImage
              full={orderImageUrl(order.receipt, photo)}
              preview={orderImageUrl(order.receipt, photo, "editor")}
              label="the buyer's photo"
              fill
            >
              <img src={orderImageUrl(order.receipt, photo, "editor")} alt="The buyer's photo" />
            </ZoomImage>
          )}
        </div>
        <figcaption className={CAPTION}>
          {order.status !== "generating" && (
            <WarningIcon weight="fill" className={WARN_ICON} aria-hidden="true" />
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
    <section aria-label="Design">
      <p className={NONE}>
        {note}: the buyer's photo, the designs and the proofs. The print file is kept for reprints.
      </p>
    </section>
  );
}

/** The pill in an image's upper-left corner that opens its tool. */
function EditPill({
  label,
  word = "Edit",
  onClick,
}: {
  label: string;
  word?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="absolute top-[8px] left-[8px] z-[2] inline-flex cursor-pointer items-center gap-[5px] rounded-pill border border-divider pt-[4px] pr-[10px] pb-[4px] pl-[8px] font-[inherit] text-sm leading-[inherit] font-semibold text-text [background:color-mix(in_srgb,var(--color-bg)_92%,transparent)] [box-shadow:var(--shadow-sm)] hover:border-accent hover:text-accent-700 [&_svg]:text-md"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <PencilSimpleIcon weight="bold" aria-hidden="true" />
      {word}
    </button>
  );
}

/** The current design beside its mockup on the ordered colour, and every version under it.
 * Either image opens full size in the Lightbox. With `onTool`, Edit pills on the design and
 * the mockup open their dialogs; the Design editor shows it `compact`, without them. */
export function DesignStage({
  page,
  onTool,
  compact = false,
}: {
  page: CustomOrderPage;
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
  const beside =
    proto("proof2") &&
    !compact &&
    order.versions.length > 1 &&
    page.custom.presentation.tools.can_pick;
  const designPreview = versionFile(order, current, "editor");
  const mockup = mockupOf(page, current, "editor");
  const fullMockup = mockupOf(page, current, "full");
  const items: LightboxItem[] = [
    {
      id: "design",
      label: `${label} · design`,
      url: designPreview,
      fullUrl: versionFile(order, current),
      placeholderUrl: versionFile(order, current, "thumbnail"),
      transparent: true,
    },
    ...(mockup
      ? [
          {
            id: "mockup",
            label: `${label} · ${order.variant.colour} mockup`,
            url: mockup,
            fullUrl: fullMockup ?? mockup,
          },
        ]
      : []),
  ];
  return (
    <section aria-label="Design">
      {beside && (
        <Candidates
          page={page}
          onZoom={() => setOpen(1)}
          pill={(tool) =>
            pills && (
              <EditPill
                label={tool === "design" ? "Refine design" : "Adjust mockup"}
                word={tool === "design" ? "Refine" : "Adjust"}
                onClick={() => pills(tool)}
              />
            )
          }
        />
      )}
      <div
        hidden={beside}
        className={`grid grid-cols-[1fr_1fr] ${beside ? "hidden!" : ""} ${compact ? "gap-2" : "gap-3 phone-landscape:gap-[6px]"}`}
      >
        <figure className={FIGURE}>
          <div
            className={`${STAGE_IMAGE} [background:repeating-conic-gradient(var(--color-neutral-200)_0_25%,var(--color-neutral-100)_0_50%)_0_0/16px_16px] [&_img]:max-h-[92%] [&_img]:max-w-[86%] [&_img]:object-contain`}
          >
            {pills && <EditPill label="Edit design" onClick={() => pills("design")} />}
            <Zoom label={label} onOpen={() => setOpen(0)}>
              <img
                src={designPreview}
                alt={label}
                className={working ? "opacity-[0.3]" : undefined}
              />
            </Zoom>
            {working && (
              <OrderStatusTag tone="busy" label="Design agent working…" className="absolute" />
            )}
          </div>
          <figcaption className={CAPTION}>
            <strong>{label}</strong> · {modelName(current.model)}
            {current.role === "approved" && (
              <span className="tag tag-accent-2 ml-[4px]">Approved</span>
            )}
          </figcaption>
        </figure>
        <figure className={FIGURE}>
          <div
            className={`${STAGE_IMAGE} bg-neutral-200 [&_img]:h-full [&_img]:w-full [&_img]:object-cover`}
          >
            {pills && <EditPill label="Edit mockup" onClick={() => pills("mockup")} />}
            <Mockup
              key={current.id}
              src={mockup}
              colour={order.variant.colour}
              label={label}
              onOpen={() => setOpen(1)}
            />
          </div>
          <figcaption className={CAPTION}>
            {`${order.variant.colour} · ${order.variant.size} · ${order.mockup ? "adjusted for this order" : "listing's mockup"}`}
          </figcaption>
        </figure>
      </div>
      {current.warning && !beside && (
        <p className="mx-0 mt-2 mb-0 flex items-center gap-[6px] rounded-sm bg-[color-mix(in_srgb,var(--color-warning)_18%,transparent)] px-[10px] py-[6px] text-md">
          <WarningIcon weight="fill" className={WARN_ICON} aria-hidden="true" />
          {current.warning}
        </p>
      )}
      {order.versions.length > 1 && !beside && (
        <VersionStrip page={page} labels={labels} compact={compact} />
      )}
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
