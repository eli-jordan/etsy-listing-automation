import { Link } from "react-router-dom";
import { orderImageUrl, type CustomOrderPage } from "../../api/orders";
import { ZoomImage } from "../../components/ZoomImage";
import { useNow } from "../../hooks/useNow";
import { buyerName, buyerPhoto, isPhotoAnswer, removedNote, since } from "./orderText";

/** What the buyer gave: their photo and each answer under the listing's question. */
export function BuyerPanel({ page }: { page: CustomOrderPage }) {
  const { order } = page.custom;
  const now = useNow();
  const photo = buyerPhoto(order);
  const removed = removedNote(order);
  const asked = new Set(page.custom.questions.map((question) => question.id));
  const unknown = Object.keys(order.answers).filter((id) => !asked.has(id));
  const texts = [
    ...page.custom.questions.filter((question) => question.type !== "photo"),
    ...unknown
      .filter((id) => !isPhotoAnswer(order.answers[id] ?? ""))
      .map((id) => ({ id, label: id })),
  ];
  const placed = since(order.ordered_at, now);
  return (
    <section className="ox-buyer" aria-label="From the buyer">
      {removed && <p className="ox-buyer__removed co-muted">{`Photo ${removed.toLowerCase()}`}</p>}
      {photo && (
        <ZoomImage full={orderImageUrl(order.receipt, photo)} label="the buyer's photo">
          <img
            className="w-[72px] flex-none aspect-square object-cover rounded-sm phone:[.ox-page--phone_&]:w-[72px]"
            src={orderImageUrl(order.receipt, photo, "thumbnail")}
            alt="The buyer's photo, small"
          />
        </ZoomImage>
      )}
      <dl className="ox-facts">
        <dt>Buyer</dt>
        <dd>
          {buyerName(order.buyer_first_name)}{" "}
          <span className="co-muted">{`· placed ${placed === "Yesterday" ? "yesterday" : placed}`}</span>
        </dd>
        {texts.map((question) => (
          <AnswerFact
            key={question.id}
            label={question.label}
            answer={order.answers[question.id]}
          />
        ))}
        <dt>Shirt</dt>
        <dd>{`${order.variant.colour} · ${order.variant.size}`}</dd>
        <dt>Listing</dt>
        <dd>
          <Link className="ox-link" to={`/listings/${encodeURIComponent(order.listing)}`}>
            {order.listing}
          </Link>
        </dd>
      </dl>
    </section>
  );
}

function AnswerFact({ label, answer }: { label: string; answer: string | undefined }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{answer ? <strong>{answer}</strong> : <span className="co-muted">None given</span>}</dd>
    </>
  );
}
