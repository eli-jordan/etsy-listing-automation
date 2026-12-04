import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { checkFollowUps, type FollowUpList, type FollowUpRow } from "../api/followUps";
import { useNow } from "../hooks/useNow";
import { useIsPhone } from "../phone/usePhone";
import { FollowUpLine, NeedsYouCard, ToSendCard, type Act } from "./followUps/FollowUpCard";
import { MessagesTab } from "./followUps/MessagesTab";
import { announceFollowUpsChanged, useFollowUps } from "./followUps/useFollowUps";
import { since } from "./orders/orderText";
import "./followUps/followUps.css";

type Tab = "orders" | "messages";

function Group({
  title,
  count,
  hint,
  children,
}: {
  title: string;
  count: number;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="co-group fu-group" aria-label={title}>
      <div className="co-group__head">
        <h2 className="co-group__title">{title}</h2>
        <span className="co-muted co-num">{count}</span>
        {hint && <span className="co-muted co-small fu-group__hint">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function CheckNow({ onChecked }: { onChecked: (list: FollowUpList) => void }) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  function check() {
    setChecking(true);
    setError("");
    checkFollowUps()
      .then((list) => {
        onChecked(list);
        announceFollowUpsChanged();
      })
      .catch((failure: unknown) =>
        setError(failure instanceof Error ? failure.message : "The check didn't finish."),
      )
      .finally(() => setChecking(false));
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        title="Read new orders, shipments, deliveries and reviews now (it also runs every hour)"
        disabled={checking}
        onClick={check}
      >
        <ArrowsClockwiseIcon aria-hidden="true" />
        {checking ? "Checking…" : "Check now"}
      </button>
      {error && (
        <p className="app__status co-sync-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function OrdersTab({
  list,
  setList,
}: {
  list: FollowUpList;
  setList: (list: FollowUpList) => void;
}) {
  const now = useNow();
  const phone = useIsPhone();
  const focus = Number(useSearchParams()[0].get("order")) || null;
  const [showDone, setShowDone] = useState(false);
  const [refusal, setRefusal] = useState("");

  const act: Act = async (action) => {
    setRefusal("");
    try {
      setList(await action());
      announceFollowUpsChanged();
      return true;
    } catch (failure) {
      setRefusal(failure instanceof Error ? failure.message : "That didn't work.");
      return false;
    }
  };

  useEffect(() => {
    if (focus) document.getElementById(`follow-up-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, list]);

  const rows = list.follow_ups;
  const of = (group: FollowUpRow["group"]) => rows.filter((row) => row.group === group);
  const toSend = of("to_send");
  const needsYou = of("needs_you");
  const waiting = of("waiting");
  const done = of("done");
  const doneShown = showDone || done.some((row) => row.receipt === focus);

  if (rows.length === 0)
    return (
      <div className="bc-empty">
        <p className="bc-empty__title">No orders to follow up yet</p>
        <p className="co-muted co-small">
          Every Etsy order shows here once it's paid. When it ships, arrives and the buyer replies,
          the next message is ready to send.
        </p>
      </div>
    );

  return (
    <>
      {refusal && (
        <p className="app__status co-sync-error" role="alert">
          {refusal}
        </p>
      )}
      {toSend.length === 0 && needsYou.length === 0 && (
        <p className="fu-clear" role="status">
          You're all caught up. New messages show here as orders ship and arrive.
        </p>
      )}
      {toSend.length > 0 && (
        <Group title="To send" count={toSend.length} hint="Oldest first">
          <div className="fu-cards">
            {toSend.map((row) => (
              <ToSendCard
                key={row.receipt}
                row={row}
                act={act}
                now={now}
                phone={phone}
                focused={row.receipt === focus}
              />
            ))}
          </div>
        </Group>
      )}
      {needsYou.length > 0 && (
        <Group title="Needs you" count={needsYou.length}>
          <div className="fu-cards">
            {needsYou.map((row) => (
              <NeedsYouCard
                key={row.receipt}
                row={row}
                act={act}
                now={now}
                focused={row.receipt === focus}
              />
            ))}
          </div>
        </Group>
      )}
      {waiting.length > 0 && (
        <Group title="Waiting" count={waiting.length} hint="On the parcel or the buyer">
          <ul className="fu-lines">
            {waiting.map((row) => (
              <FollowUpLine key={row.receipt} row={row} act={act} focused={row.receipt === focus} />
            ))}
          </ul>
        </Group>
      )}
      {done.length > 0 && (
        <Group title="Done" count={done.length}>
          {doneShown ? (
            <ul className="fu-lines">
              {done.map((row) => (
                <FollowUpLine
                  key={row.receipt}
                  row={row}
                  act={act}
                  focused={row.receipt === focus}
                />
              ))}
            </ul>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => setShowDone(true)}>
              <CaretDownIcon aria-hidden="true" />
              Show the {done.length} finished
            </button>
          )}
        </Group>
      )}
    </>
  );
}

export function FollowUpsPage() {
  const { list, setList, error } = useFollowUps();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "messages" ? "messages" : "orders";
  const now = useNow();
  const pick = (next: Tab) => setParams(next === "orders" ? {} : { tab: next }, { replace: true });

  return (
    <>
      <div className="page-head">
        <h1 className="page-head__title">Follow-ups</h1>
        {list && (
          <span className="page-head__meta">
            {list.synced_at
              ? `Checked Etsy ${since(list.synced_at, now).toLowerCase()}`
              : "Not checked with Etsy yet"}
          </span>
        )}
        <div className="page-head__actions">
          <CheckNow onChecked={setList} />
        </div>
      </div>
      <p className="fu-lede co-muted">
        Every Etsy order gets a note when it ships, a check-in once it arrives, and a review request
        if the buyer is happy. Send each from here in one click; Studio assist fills it in on Etsy.
      </p>

      <div className="fu-tabs" role="tablist" aria-label="Follow-ups">
        <button
          type="button"
          role="tab"
          id="fu-tab-orders"
          aria-controls="fu-panel-orders"
          aria-selected={tab === "orders"}
          className="fu-tab"
          onClick={() => pick("orders")}
        >
          Orders
          {list && list.to_send + list.needs_you > 0 && (
            <span className="co-nav-count fu-tab-count">{list.to_send + list.needs_you}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          id="fu-tab-messages"
          aria-controls="fu-panel-messages"
          aria-selected={tab === "messages"}
          className="fu-tab"
          onClick={() => pick("messages")}
        >
          Messages
        </button>
      </div>

      <div
        role="tabpanel"
        id="fu-panel-orders"
        aria-labelledby="fu-tab-orders"
        hidden={tab !== "orders"}
      >
        {error && (
          <p className="app__status" role="alert">
            {error}
          </p>
        )}
        {list?.sync_error && (
          <p className="app__status co-sync-error" role="alert">
            The last check couldn't finish everything: {list.sync_error}
          </p>
        )}
        {list?.extension_alert && (
          <p className="app__status co-sync-error" role="alert">
            {list.extension_alert}
          </p>
        )}
        {list && <OrdersTab list={list} setList={setList} />}
      </div>
      {tab === "messages" && (
        <div role="tabpanel" id="fu-panel-messages" aria-labelledby="fu-tab-messages">
          <MessagesTab />
        </div>
      )}
    </>
  );
}
