import { useState } from "react";
import { type AskingCard as Asking, type SellerTag, setMessageKind } from "../../api/orders";
import { menuDirection } from "./timelineMenu";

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
    void setMessageKind(receipt, message, kind)
      .then((why) => (why ? setRefusal(why) : done()))
      .catch(() => setRefusal("The message was not tagged."))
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
    <section className="ox-next" aria-label="What was this message?">
      <div>
        <span className="ox-next__eyebrow">Next</span>
        <h2 className="ox-next__title">What was this message?</h2>
      </div>
      <figure className="fu-quote">
        <blockquote>“{asking.text}”</blockquote>
        <figcaption className="co-small co-muted">
          You sent this on Etsy and the app couldn't tell which message it was. The order moves on
          as the one you pick.
        </figcaption>
      </figure>
      <div className="ox-next__actions">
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
        <p className="ox-refused" role="alert">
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
  const [menu, setMenu] = useState<"down" | "up" | null>(null);
  const [chosen, setChosen] = useState<SellerTag["others"][number] | null>(null);
  const { busy, refusal, tag } = useTagging(receipt, message, () => {
    setChosen(null);
    onTagged();
  });
  return (
    <div className="ox-tl__class">
      <span className="ox-chip">{placed.label}</span>
      {chosen === null && <span className="ox-tl__action">{BY[placed.by]}</span>}
      {chosen !== null && (
        <>
          <span className="ox-tl__action">
            {`→ Tag as ${chosen.label.toLowerCase()}: a follow-up it was taken for is due again; a proof or reminder step it took stays where it moved.`}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => tag(chosen.kind)}
          >
            Confirm
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setChosen(null)}>
            Cancel
          </button>
        </>
      )}
      {chosen === null && placed.others.length > 0 && (
        <span className="row-menu ox-tl__fix">
          <button
            type="button"
            className="ox-link"
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            onClick={(e) => setMenu(menu === null ? menuDirection(e.currentTarget) : null)}
          >
            Not right?
          </button>
          {menu && (
            <span
              className={
                menu === "up"
                  ? "row-menu__panel ox-tl__menu ox-tl__menu--up"
                  : "row-menu__panel ox-tl__menu"
              }
              role="menu"
            >
              {placed.others.map((other) => (
                <button
                  key={other.kind}
                  type="button"
                  role="menuitem"
                  className="row-menu__item"
                  onClick={() => {
                    setChosen(other);
                    setMenu(null);
                  }}
                >
                  Mark as {other.label.toLowerCase()}
                </button>
              ))}
            </span>
          )}
        </span>
      )}
      {refusal && (
        <p className="ox-refused" role="alert">
          {refusal}
        </p>
      )}
    </div>
  );
}
