import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useId, useState, type KeyboardEvent } from "react";
import type { CustomOrderPage } from "../../api/orders";
import { ErrorText } from "../../components/ui/ErrorText";
import { designShown, type ShownVersion } from "./mainPictures";
import { modelName } from "./orderText";
import { ON_PICTURE, ToolPill } from "./ToolPill";
import { WARN_ICON } from "./ui";
import type { OpenTool } from "./useOrderPage";
import { VersionLightbox, type VersionPicture } from "./VersionLightbox";
import { usePickVersion } from "./versionPick";

const STEP: Record<string, number | undefined> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

const FILLS = "absolute inset-0 size-full";

/** The version on the shirt. Its design stands in until the shirt has loaded over it, and where
 * there is none. */
function Shirt({ shown, colour, label }: { shown: ShownVersion; colour: string; label: string }) {
  const { mockup, design, thumbnail } = shown;
  const [failed, setFailed] = useState<string | null>(null);
  const drawn = mockup !== null && failed !== mockup;
  return (
    <>
      <img
        className={`${FILLS} object-contain p-[12%]`}
        src={drawn ? thumbnail : design}
        alt={drawn ? "" : label}
      />
      {drawn ? (
        <img
          className={`${FILLS} object-cover`}
          src={mockup}
          alt={`${label} on the ${colour} mockup`}
          onError={() => setFailed(mockup)}
        />
      ) : (
        <span className="absolute inset-x-0 bottom-[8px] text-center text-sm text-ink-soft">
          {mockup ? `No mockup photo in ${colour}` : "No proof mockup yet"}
        </span>
      )}
    </>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span
      className={`pointer-events-none absolute top-[9px] right-[9px] grid size-[28px] place-items-center rounded-[50%] text-[16px] text-[#fff] ${on ? "bg-accent [box-shadow:0_0_0_2px_#fff]" : "bg-[rgb(255_255_255/80%)] [box-shadow:0_0_0_2px_rgb(32_30_29/40%)]"}`}
      aria-hidden="true"
    >
      {on && <CheckIcon weight="bold" />}
    </span>
  );
}

function VersionTile({
  shown,
  label,
  colour,
  on,
  reached,
  onTool,
  onPress,
  onDesign,
}: {
  shown: ShownVersion;
  label: string;
  colour: string;
  on: boolean;
  /** Tab stops at this one of the group. */
  reached: boolean;
  onTool: OpenTool | null;
  onPress: () => void;
  onDesign: () => void;
}) {
  const { version, thumbnail } = shown;
  const about = useId();
  return (
    <div
      role="group"
      aria-label={label}
      className={`@container min-w-0 scroll-mt-[72px] scroll-mb-(--foot) overflow-hidden rounded-[12px] bg-neutral-100 ${on ? "[box-shadow:0_0_0_3px_var(--color-accent)]" : "[box-shadow:0_0_0_1.5px_var(--color-divider)]"}`}
    >
      <div className="relative aspect-square bg-neutral-200">
        <button
          type="button"
          role="radio"
          aria-checked={on}
          aria-label={label}
          aria-describedby={about}
          tabIndex={reached ? 0 : -1}
          className={`${FILLS} rounded-none p-0 [border:0] [background:none] focus-visible:[outline:3px_solid_var(--color-text)] focus-visible:outline-offset-[-7px] ${on ? "cursor-zoom-in" : "cursor-pointer"}`}
          onClick={onPress}
        >
          <Shirt shown={shown} colour={colour} label={label} />
        </button>
        {on && onTool && (
          <ToolPill
            word="Adjust"
            label={`Adjust ${label}'s mockup`}
            className={ON_PICTURE}
            onClick={() => onTool("mockup")}
          />
        )}
        <Tick on={on} />
      </div>
      <div className="flex flex-wrap items-center gap-x-[8px] gap-y-[6px] p-[8px] @[240px]:flex-nowrap">
        <button
          type="button"
          className="flex-none cursor-zoom-in rounded-sm p-0 [border:0] [background:none] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          aria-label={`View ${label}'s design full size`}
          onClick={onDesign}
        >
          <img
            className="block size-[36px] @[240px]:size-[42px] rounded-sm bg-neutral-200 object-contain"
            src={thumbnail}
            alt=""
          />
        </button>
        <span className="min-w-0 flex-1 leading-[1.3]">
          <b className="block truncate text-sm @[240px]:text-base">{label}</b>
          <span
            id={about}
            className="block text-xs text-ink-soft @[240px]:truncate @[240px]:text-sm"
          >
            {modelName(version.model)}
          </span>
        </span>
        {onTool && (
          // Under the name where there is no room beside it, and there on every version, so a
          // pick changes no height.
          <span className="flex h-[32px] flex-[1_0_100%] items-center @[240px]:h-auto @[240px]:flex-none @[240px]:empty:hidden">
            {on && (
              <ToolPill word="Refine" label={`Refine ${label}`} onClick={() => onTool("design")} />
            )}
          </span>
        )}
      </div>
      {version.warning && (
        <p className="m-0 flex gap-[6px] bg-[color-mix(in_srgb,var(--color-warning)_18%,var(--color-neutral-100))] px-[10px] py-[7px] text-sm leading-[1.35]">
          <WarningIcon
            weight="fill"
            className={`${WARN_ICON} mt-[2px] flex-none`}
            aria-hidden="true"
          />
          {version.warning}
        </p>
      )}
    </div>
  );
}

/** Every version the seller can pick from, on the shirt at one size, two to a row. A press picks
 * one, and opens the picked one full size. */
export function VersionChoice({
  page,
  onTool,
}: {
  page: CustomOrderPage;
  onTool: OpenTool | null;
}) {
  const { order, presentation } = page.custom;
  const { pick, refusal } = usePickVersion(order);
  const [open, setOpen] = useState<{ id: string; first: VersionPicture } | null>(null);
  const { versions } = designShown(page);
  const inOrder = order.versions.flatMap(
    ({ id }) => versions.find((v) => v.version.id === id) ?? [],
  );
  const current = inOrder.findIndex(({ version }) => version.id === order.current_version);
  const opened = open && versions.find(({ version }) => version.id === open.id);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[event.key];
    const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
    const at = radios.findIndex((radio) => radio === event.target);
    if (step === undefined || at < 0) return;
    event.preventDefault();
    const to = (at + step + radios.length) % radios.length;
    // The whole tile comes clear of the strip, not only the shirt that has the focus.
    radios[to]?.focus({ preventScroll: true });
    radios[to]?.closest('[role="group"]')?.scrollIntoView({ block: "nearest" });
    const next = inOrder[to];
    if (next) pick(next.version.id);
  };

  return (
    <section aria-label="Design">
      <div
        className="grid grid-cols-2 [align-items:start] gap-[13px] p-[3px] phone:gap-[10px]"
        role="radiogroup"
        aria-label="Versions"
        onKeyDown={onKeyDown}
      >
        {inOrder.map((shown, at) => {
          const { id } = shown.version;
          const on = at === current;
          return (
            <VersionTile
              key={id}
              shown={shown}
              label={presentation.version_labels[id] ?? id}
              colour={order.variant.colour}
              on={on}
              reached={at === Math.max(current, 0)}
              onTool={onTool}
              onPress={() => (on ? setOpen({ id, first: "mockup" }) : pick(id))}
              onDesign={() => setOpen({ id, first: "design" })}
            />
          );
        })}
      </div>
      {refusal && <ErrorText className="mt-2">{refusal}</ErrorText>}
      {open && opened && (
        <VersionLightbox
          page={page}
          shown={opened}
          first={open.first}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
