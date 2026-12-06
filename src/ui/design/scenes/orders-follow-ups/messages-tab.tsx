import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { Shell } from "./_parts";

export const meta = {
  title: "Orders · Follow-up messages tab · retired",
  viewport: "laptop",
  description:
    "Retired: the first card-per-message take. The built tab uses the custom listing's Buyer messages layout (list on the left, Preview or Edit on the right).",
};

const CHIPS = ["Buyer's first name", "Product", "Tracking link", "Tracking number", "Carrier", "Review link", "Shop name", "Signature"];

const TEMPLATES = [
  {
    title: "Shipped",
    when: <>Once Etsy marks the order shipped.</>,
    on: true,
    text: "Hi {buyer_first_name},\n\nGreat news, your {product} is on its way!\n\nYou can follow it here: {tracking_url}\n\nIf anything isn't right when it arrives, just message me and I'll sort it out.\n\nThanks so much for your order,\n{signature}",
    preview:
      "Hi Sam,\n\nGreat news, your Rubber Duck Debugging Tee is on its way!\n\nYou can follow it here: https://www.ups.com/track?tracknum=1Z999…\n\nIf anything isn't right when it arrives, just message me and I'll sort it out.\n\nThanks so much for your order,\nEli",
  },
  {
    title: "Delivered check-in",
    when: (
      <>
        <input className="input fu-days__input" defaultValue={1} aria-label="Days after delivery" /> day after
        Printify reports it delivered.
      </>
    ),
    on: true,
    text: "Hi {buyer_first_name},\n\nYour {product} should have arrived. How do you like it?\n\n{signature}",
    preview: "Hi Sam,\n\nYour Rubber Duck Debugging Tee should have arrived. How do you like it?\n\nEli",
  },
  {
    title: "Review request",
    when: <>When their reply reads happy and they haven't reviewed yet.</>,
    on: true,
    text: "So glad you love it, {buyer_first_name}!\n\nIf you have a moment, a review would mean a lot to a small shop like mine: {review_url}\n\n{signature}",
    preview:
      "So glad you love it, Sam!\n\nIf you have a moment, a review would mean a lot to a small shop like mine: https://www.etsy.com/your/purchases\n\nEli",
  },
];

export default function Frame() {
  return (
    <Shell>
      <div className="page-head">
        <h1 className="page-head__title">Orders</h1>
        <span className="page-head__meta">Synced with Etsy 12 minutes ago</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-secondary">
            <ArrowsClockwiseIcon aria-hidden="true" />
            Sync orders
          </button>
        </div>
      </div>
      <div className="line-tabs" role="tablist" aria-label="Orders">
        <button type="button" role="tab" aria-selected={false} className="line-tab" data-goto="orders-follow-ups/list">
          Orders <span className="co-nav-count fu-tab-count">6</span>
        </button>
        <button type="button" role="tab" aria-selected className="line-tab">
          Follow-up messages
        </button>
      </div>
      <p className="ofu-admin-lede co-muted">
        Every order gets these once it ships, custom orders included. Each one shows on its order, ready to send;
        Studio assist fills it in on Etsy. Changes save as you go.
      </p>
      <fieldset className="fu-messages">
        <div className="fu-messages__top">
          <label className="fu-signature">
            Sign messages as
            <input className="input" defaultValue="Eli" />
          </label>
        </div>
        {TEMPLATES.map((t) => (
          <section key={t.title} className="fu-template" aria-label={t.title}>
            <div className="fu-template__head">
              <h2 className="fu-template__title">{t.title}</h2>
              <label className="fu-switch">
                <input type="checkbox" defaultChecked={t.on} />
                Send this message
              </label>
            </div>
            <p className="fu-template__when co-muted co-small">{t.when}</p>
            <div className="fu-template__grid">
              <div className="fu-template__edit">
                <textarea className="input fu-template__text" rows={9} defaultValue={t.text} aria-label={`${t.title} text`} />
                <div className="fu-chips" aria-label="Insert">
                  {CHIPS.map((c) => (
                    <button key={c} type="button" className="fu-chip">
                      {c}
                    </button>
                  ))}
                </div>
              </div>
              <div className="fu-preview">
                <span className="co-muted co-small">Preview for a sample order</span>
                <p className="fu-message">{t.preview}</p>
              </div>
            </div>
          </section>
        ))}
      </fieldset>
    </Shell>
  );
}
