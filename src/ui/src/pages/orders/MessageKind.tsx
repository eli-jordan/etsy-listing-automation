import { useState } from "react";
import { client } from "../../api/client";
import { type AskingCard as Asking, type SellerTag } from "../../api/orders";
import { errorMessage } from "../../errors";
import { ConfirmCorrection, NotRightMenu } from "./NotRight";
import {
  CHIP,
  NEXT,
  NEXT_ACTIONS,
  NEXT_EYEBROW,
  NEXT_TITLE,
  READING_ACTION,
  READING_ROW,
  QUOTE,
  QUOTE_TEXT,
  REFUSED,
} from "./ui";

const OWN_WORDS = "own_words";

/** The seller's own words read as *My own words* on the seller's own buttons. */
function choiceLabel({ kind, label }: { kind: string; label: string }): string {
  return kind === OWN_WORDS ? "My own words" : label;
}

/** Tags a seller message as `kind`; `done` runs once the order took it. */
function useTagging(receipt: number, message: string, done: () => void) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const tag = (kind: string) => {
    if (busy) return;
    setBusy(true);
    setRefusal("");
    client
      .POST("/api/orders/{receipt}/messages/{message}/kind", {
        params: { path: { receipt, message } },
        body: { kind },
      })
      .then(done)
      .catch((failure: unknown) => setRefusal(errorMessage(failure)))
      .finally(() => setBusy(false));
  };
  return { busy, refusal, tag };
}

/** *What was this message?*: a message the seller sent that neither the classifier nor its
 * reading turns could place. Each button moves the order as that message would. */
export function AskingCard({
  asking,
  receipt,
  onTagged,
}: {
  asking: Asking;
  receipt: number;
  onTagged: () => void;
}) {
  const { busy, refusal, tag } = useTagging(receipt, asking.message_id, onTagged);
  return (
    <section className={NEXT} aria-label="What was this message?">
      <div>
        <span className={NEXT_EYEBROW}>Next</span>
        <h2 className={NEXT_TITLE}>What was this message?</h2>
      </div>
      <figure className={QUOTE}>
        <blockquote className={QUOTE_TEXT}>“{asking.text}”</blockquote>
        <figcaption className="text-[12.5px] text-ink-60">
          You sent this on Etsy and the app couldn't tell which message it was. The order moves on
          as the one you pick.
        </figcaption>
      </figure>
      <div className={NEXT_ACTIONS}>
        {asking.kinds.map((choice) => (
          <button
            key={choice.kind}
            type="button"
            className={choice.kind === OWN_WORDS ? "btn btn-ghost" : "btn btn-secondary"}
            disabled={busy}
            onClick={() => tag(choice.kind)}
          >
            {choiceLabel(choice)}
          </button>
        ))}
      </div>
      {refusal && (
        <p className={REFUSED} role="alert">
          {refusal}
        </p>
      )}
    </section>
  );
}

const BY: Record<SellerTag["by"], string> = {
  classifier: "Matched by the app",
  ai: "Read by the agent",
  seller: "Tagged by you",
};

/** A placed seller message's tag and **Not right?**: the seller picks what it really was and
 * confirms. A follow-up it was taken for is due again; a custom step it took stays. */
export function PlacedTag({
  placed,
  receipt,
  message,
  onTagged,
}: {
  placed: SellerTag;
  receipt: number;
  message: string;
  onTagged: () => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const { busy, refusal, tag } = useTagging(receipt, message, () => {
    setChosen(null);
    onTagged();
  });
  const others = placed.others.map(({ kind, label }) => ({ value: kind, label }));
  const picked = others.find((other) => other.value === chosen);
  return (
    <div className={READING_ROW}>
      <span className={CHIP.plain}>{placed.label}</span>
      {!picked && <span className={READING_ACTION}>{BY[placed.by]}</span>}
      {picked && (
        <ConfirmCorrection
          says={`→ Tag as ${picked.label.toLowerCase()}: a follow-up it was taken for is due again; a proof or reminder step it took stays where it moved.`}
          busy={busy}
          onConfirm={() => tag(picked.value)}
          onCancel={() => setChosen(null)}
        />
      )}
      {!picked && others.length > 0 && <NotRightMenu choices={others} onPick={setChosen} />}
      {refusal && (
        <p className={REFUSED} role="alert">
          {refusal}
        </p>
      )}
    </div>
  );
}
