import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import type { ReviewListing } from "../../../api/batches";
import { Key } from "../parts/Key";
import { Note } from "../parts/Note";
import { Board, usePicturesOn } from "../pictureBoard";
import { type Button, type Case, nextWaiting, PART } from "../reviewRules";
import { useKeys } from "../useKeys";
import { useMainButton } from "../useMainButton";
import type { Reviewing } from "../useReview";
import { useContext } from "react";

/** One box for everything that can stand there. */
const BOX =
  "min-h-[52px] w-[clamp(224px,calc(var(--wall)*0.36),300px)] flex-none justify-center text-center";
const NEXT =
  "btn-secondary [border:1.5px_solid_var(--color-accent)] [background:var(--color-neutral-100)] text-accent-700 hover:[background:color-mix(in_srgb,var(--color-accent)_9%,var(--color-neutral-100))]!";

function MainButton({ button, onPress }: { button: Button; onPress: () => void }) {
  const approves = button.does !== "next";
  return (
    <button
      type="button"
      onClick={onPress}
      aria-disabled={button.does === null || undefined}
      className={`btn ${BOX} gap-[9px] text-[16px] whitespace-nowrap ${approves ? "btn-primary" : NEXT}`}
    >
      {approves && <CheckIcon weight="bold" className="flex-none" aria-hidden="true" />}
      {button.words}
      <Key
        className={`min-w-[21px] px-[6px] py-[4px] ${approves ? "bg-[rgb(255_255_255/20%)]" : "bg-ink-8"}`}
      >
        ↵
      </Key>
    </button>
  );
}

/** In the button's place while a part of the setup isn't the batch's: there is nothing to approve
 * until that is settled. */
function Asks({ line }: Extract<Case, { is: "asks" }>) {
  return (
    <p
      className={`${BOX} m-0 flex flex-col rounded-[12px] px-[10px] leading-[1.35] text-warning-ink bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))]`}
    >
      <b>The {PART[line.part]} isn&apos;t the batch&apos;s</b>
      <span className="text-sm">Settle it in the full editor</span>
    </p>
  );
}

/** The right of the page's foot: the main button, and what there is to say beside it. */
export function Decision({
  at,
  listing,
  reviewing,
  covered,
  onGo,
}: {
  at: number;
  listing: ReviewListing;
  reviewing: Reviewing;
  covered: boolean;
  onGo: (row: string) => void;
}) {
  const next = nextWaiting(reviewing.review.listings, at);
  const goOn = () => onGo(next?.row ?? "end");
  const { applies, button, press } = useMainButton({
    listing,
    pictures: usePicturesOn(useContext(Board)),
    more: next !== undefined,
    covered,
    onApprove: () => {
      reviewing.approve(listing, true);
      goOn();
    },
    onNext: goOn,
  });
  useKeys(covered ? {} : { Enter: press });
  return (
    <div className="ml-auto flex min-w-0 items-center gap-[18px] max-[1360px]:gap-[12px]">
      <Note applies={applies} listing={listing} reviewing={reviewing} onGo={onGo} />
      {applies.is === "asks" && <Asks {...applies} />}
      {button && <MainButton button={button} onPress={press} />}
    </div>
  );
}
