import type { ListingBuyerMessages, MessageKindInfo } from "../../../api/listingMessages";
import type { ListingDetail } from "../../../types";
import { MessageDetail } from "./MessageDetail";
import { MessageEditor } from "./MessageEditor";
import { isEdited, WHEN } from "./model";
import { type BuyerMessages, useBuyerMessages } from "./useBuyerMessages";
import { MUTED } from "./ui";
import { LoadingLine } from "../../../components/ui/EmptyState";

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
      <p className={MUTED} role="alert">
        {messages.loadError}
      </p>
    );
  if (messages.data === null) return <LoadingLine>Loading the buyer messages…</LoadingLine>;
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
  const byKind = new Map(data.kinds.map((info) => [info.kind, info]));
  return (
    <MessageEditor
      label="Buyer messages"
      initial="proof"
      entries={data.kinds.map((info) => {
        const source = messages.source(info.kind);
        const file = source.kind === "file" ? messages.files[source.ref] : undefined;
        return {
          kind: info.kind,
          title: info.title,
          when: WHEN[info.kind],
          edited: isEdited(file, messages.textOf(info.kind)),
          tag: <SourceTag info={info} messages={messages} />,
        };
      })}
      onChoose={messages.clearSave}
      pane={(kind, onBack) => {
        const info = byKind.get(kind);
        return (
          info && (
            <MessageDetail
              key={kind}
              listing={listing}
              info={info}
              data={data}
              messages={messages}
              onBack={onBack}
            />
          )
        );
      }}
    />
  );
}

function SourceTag({ info, messages }: { info: MessageKindInfo; messages: BuyerMessages }) {
  const source = messages.source(info.kind);
  if (source.kind === "listing") return <span className="tag tag-accent">This listing</span>;
  if (source.ref === info.default_ref) return <span className="tag tag-neutral">Shop default</span>;
  return <span className="tag tag-neutral">{messages.files[source.ref]?.title ?? source.ref}</span>;
}
