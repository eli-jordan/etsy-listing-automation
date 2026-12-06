// The simulator's controls for what happens outside the conversation: Printify approving,
// shipping and delivering the order, the buyer reviewing or cancelling it on Etsy, and the
// follow-ups' waits skipped. The server says which apply now.
import { useCallback, useState } from "react";
import { act, getControls, type OrderAction, type OrderControls } from "./api";
import type { Say } from "./events";
import { usePolling } from "./navigation";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function OrderControlsCard({ receipt, say }: { receipt: number; say: Say }) {
  const [controls, setControls] = useState<OrderControls | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const load = useCallback(async () => {
    try {
      setControls(await getControls(receipt));
    } catch {
      setControls(null);
    }
  }, [receipt]);
  usePolling(load, 2000, [receipt]);

  const run = async (action: OrderAction, review?: { rating: number; text: string }) => {
    setBusy(true);
    try {
      const done = await act(receipt, action, review);
      const ran = done.ran.length ? ` Ran ${done.ran.join(", ")}.` : "";
      say({ text: `${done.text}${ran}` });
      setReviewing(false);
      await load();
    } catch (error) {
      say({ text: errorText(error), error: true });
    } finally {
      setBusy(false);
    }
  };

  if (!controls) return null;
  return (
    <section className="sim-card sim-card--harness" aria-label="Printify, Etsy and follow-ups">
      <header className="sim-card__head">Simulator · Printify and Etsy</header>
      <dl className="sim-facts">
        <dt>Order</dt>
        <dd>{controls.custom ? "Custom" : "Stock design"}</dd>
        <dt>Printify</dt>
        <dd>{controls.printify ?? "No order yet"}</dd>
        <dt>Etsy</dt>
        <dd>{controls.etsy}</dd>
        <dt>Follow-ups</dt>
        <dd>
          {controls.follow_up ? (
            <>
              <strong>{controls.follow_up.label}</strong>
              <span className="sim-muted"> · {controls.follow_up.next}</span>
            </>
          ) : (
            "Not synced yet"
          )}
        </dd>
      </dl>
      <div className="sim-controls">
        {controls.actions.map((a) =>
          a.action === "review" ? (
            <button
              key={a.action}
              type="button"
              className="btn btn-secondary sim-btn-sm"
              title={a.hint}
              disabled={busy}
              onClick={() => setReviewing((now) => !now)}
            >
              {a.label}
            </button>
          ) : (
            <button
              key={a.action}
              type="button"
              className={
                a.action === "cancel" ? "btn btn-ghost sim-btn-sm" : "btn btn-secondary sim-btn-sm"
              }
              title={a.hint}
              disabled={busy}
              onClick={() => void run(a.action)}
            >
              {a.label}
            </button>
          ),
        )}
      </div>
      {reviewing && <ReviewForm busy={busy} onLeave={(review) => void run("review", review)} />}
      {controls.actions.length === 0 && (
        <p className="sim-muted sim-card__hint">Nothing more happens to this order.</p>
      )}
    </section>
  );
}

function ReviewForm({
  busy,
  onLeave,
}: {
  busy: boolean;
  onLeave: (review: { rating: number; text: string }) => void;
}) {
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("Love it, great quality!");
  return (
    <form
      className="sim-review"
      onSubmit={(event) => {
        event.preventDefault();
        onLeave({ rating, text });
      }}
    >
      <label>
        Stars{" "}
        <select value={rating} onChange={(e) => setRating(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {"★".repeat(n)}
            </option>
          ))}
        </select>
      </label>
      <input
        className="input"
        aria-label="Review"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn btn-primary sim-btn-sm" disabled={busy}>
        Leave review
      </button>
    </form>
  );
}
