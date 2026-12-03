import { useState } from "react";
import type {
  ListingBuyerMessages,
  MessageKind,
  MessageKindInfo,
} from "../../../api/listingMessages";
import { useIsPhone } from "../../../phone/usePhone";
import type { ListingDetail } from "../../../types";
import { MessageDetail } from "./MessageDetail";
import { isEdited, WHEN } from "./model";
import { type BuyerMessages, useBuyerMessages } from "./useBuyerMessages";
import "./buyerMessages.css";

/**
 * A custom listing's Buyer messages tab (interactions, *Buyer messages tab*): each message the
 * app drafts for this listing's orders takes its text from a common-copy file (the shop's
 * default unless the listing names another) or from text written for this listing alone. A
 * phone shows the list first, a message a tap away.
 */
export function BuyerMessagesTab({
  detail,
  onUpdate,
  onFlush,
}: {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
}) {
  const messages = useBuyerMessages({ detail, onUpdate, onFlush });
  if (messages.loadError !== null)
    return (
      <p className="bm-muted" role="alert">
        {messages.loadError}
      </p>
    );
  if (messages.data === null) return <p className="bm-muted">Loading the buyer messages…</p>;
  return <Loaded listing={detail.name} data={messages.data} messages={messages} />;
}

function Loaded({
  listing,
  data,
  messages,
}: {
  listing: string;
  data: ListingBuyerMessages;
  messages: BuyerMessages;
}) {
  const isPhone = useIsPhone();
  const [selected, setSelected] = useState<MessageKind>("proof");
  const [phoneDetail, setPhoneDetail] = useState(false);

  const choose = (kind: MessageKind) => {
    setSelected(kind);
    messages.clearSave();
    setPhoneDetail(true);
  };
  const info = data.kinds.find((k) => k.kind === selected) ?? data.kinds[0];
  if (info === undefined) return null;
  const detailView = (
    <MessageDetail
      key={info.kind}
      listing={listing}
      info={info}
      data={data}
      messages={messages}
      onBack={isPhone ? () => setPhoneDetail(false) : undefined}
    />
  );
  const list = (
    <MessageList
      kinds={data.kinds}
      messages={messages}
      current={isPhone ? null : selected}
      onChoose={choose}
    />
  );

  if (isPhone) return <div className="bm">{phoneDetail ? detailView : list}</div>;
  return (
    <div className="bm bm--split">
      {list}
      {detailView}
    </div>
  );
}

function MessageList({
  kinds,
  messages,
  current,
  onChoose,
}: {
  kinds: MessageKindInfo[];
  messages: BuyerMessages;
  current: MessageKind | null;
  onChoose: (kind: MessageKind) => void;
}) {
  return (
    <ol className="bm-list" aria-label="Buyer messages">
      {kinds.map((item, index) => {
        const source = messages.source(item.kind);
        const file = source.kind === "file" ? messages.files[source.ref] : undefined;
        return (
          <li key={item.kind}>
            <button
              type="button"
              className="bm-item"
              aria-current={item.kind === current || undefined}
              onClick={() => onChoose(item.kind)}
            >
              <span className="bm-item__step">{index + 1}</span>
              <span className="bm-item__title">
                {item.title}
                {isEdited(file, messages.textOf(item.kind)) && (
                  <span className="bm-edited">Edited</span>
                )}
              </span>
              <span className="bm-item__when">{WHEN[item.kind]}</span>
              <span className="bm-item__source">
                <SourceTag info={item} messages={messages} />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function SourceTag({ info, messages }: { info: MessageKindInfo; messages: BuyerMessages }) {
  const source = messages.source(info.kind);
  if (source.kind === "listing") return <span className="tag tag-accent">This listing</span>;
  if (source.ref === info.default_ref) return <span className="tag tag-neutral">Shop default</span>;
  return <span className="tag tag-neutral">{messages.files[source.ref]?.title ?? source.ref}</span>;
}
