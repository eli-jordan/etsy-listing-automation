import { Link } from "react-router-dom";
import { orderImageUrl, type CustomOrderPage } from "../../api/orders";
import { ZoomImage } from "../../components/ZoomImage";
import { useNow } from "../../hooks/useNow";
import { buyerPhoto, isPhotoAnswer, removedNote, since } from "./orderText";
import { PeopleFacts } from "./people";
import { ShipByFacts } from "./ShipBy";
import { BUYER, FACTS, LINK } from "./ui";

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
    <section className={BUYER} aria-label="From the buyer">
      {removed && <p className="text-ink-soft">{`Photo ${removed.toLowerCase()}`}</p>}
      {photo && (
        <ZoomImage full={orderImageUrl(order.receipt, photo)} label="the buyer's photo">
          <img
            className="aspect-square w-[72px] flex-none rounded-sm object-cover"
            src={orderImageUrl(order.receipt, photo, "thumbnail")}
            alt="The buyer's photo, small"
          />
        </ZoomImage>
      )}
      <dl className={FACTS}>
        <PeopleFacts
          recipient={page.recipient}
          buyer={order.buyer_first_name ?? null}
          placed={placed === "Yesterday" ? "yesterday" : placed}
        />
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
          <Link className={LINK} to={`/listings/${encodeURIComponent(order.listing)}`}>
            {order.listing}
          </Link>
        </dd>
        <ShipByFacts page={page} />
      </dl>
    </section>
  );
}

function AnswerFact({ label, answer }: { label: string; answer: string | undefined }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {answer ? <strong>{answer}</strong> : <span className="text-ink-soft">None given</span>}
      </dd>
    </>
  );
}
