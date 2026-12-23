import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "../errors";
import { useData } from "../shell/query";
import { getOverview, type Overview } from "./api";
import { CHECKED_EVENT, CHECK_NOW_EVENT, type Toast } from "./events";
import { ConversationPage } from "./ConversationPage";
import { InboxPage } from "./InboxPage";
import { onLink, pageFor, useLocation, type Page } from "./navigation";
import { OrderPage } from "./OrderPage";
import { PurchasePage } from "./PurchasePage";

export function Simulator() {
  const url = useLocation();
  const page = pageFor(url);
  const [toast, setToast] = useState<Toast | null>(null);

  const read = useData({ queryKey: ["sim-overview"], queryFn: getOverview, refetchInterval: 2000 });
  const overview = read.data ?? null;
  const offline = read.error ? errorMessage(read.error) : "";
  const refresh = read.refetch;

  const say = useCallback((next: Toast) => setToast(next), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.error ? 8000 : 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const heard = (event: Event) => {
      const detail = (event as CustomEvent<{ text: string; error?: boolean }>).detail;
      setToast(detail.error ? { text: detail.text, error: true } : { text: detail.text });
      void refresh();
    };
    window.addEventListener(CHECKED_EVENT, heard);
    return () => window.removeEventListener(CHECKED_EVENT, heard);
  }, [refresh]);

  const checkNow = () => {
    say({ text: "Asked the Listings extension to run its hourly check here…" });
    window.dispatchEvent(new CustomEvent(CHECK_NOW_EVENT));
  };

  const copied = overview?.copied_at ? new Date(overview.copied_at).toLocaleString("en-GB") : null;
  return (
    <div className="sim">
      <div className="sim-bar">
        <span className="sim-bar__badge">Test simulator</span>
        <span className="sim-bar__info" title={overview?.workspace}>
          {offline || (
            <>
              Test app{" "}
              <a href="/orders" target="_blank" rel="noreferrer">
                {location.host}
              </a>
              {copied && ` · workspace copied from live ${copied}`} · fake Etsy and Printify, real
              design runs
            </>
          )}
        </span>
        <button type="button" className="btn btn-secondary sim-btn-sm" onClick={checkNow}>
          Run hourly check now
        </button>
        <a
          className="btn btn-primary sim-btn-sm"
          href="/simulator/purchase"
          onClick={onLink("/simulator/purchase")}
        >
          New buyer purchase
        </a>
      </div>
      <div className="sim-view">
        <View page={page} overview={overview} refresh={refresh} say={say} />
      </div>
      {toast && (
        <div
          className={toast.error ? "sim-toast sim-toast--error" : "sim-toast"}
          role={toast.error ? "alert" : "status"}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

function View({
  page,
  overview,
  refresh,
  say,
}: {
  page: Page;
  overview: Overview | null;
  refresh: () => Promise<unknown>;
  say: (toast: Toast) => void;
}) {
  if (page.kind === "purchase") return <PurchasePage say={say} />;
  if (page.kind === "order")
    return <OrderPage receipt={page.receipt} overview={overview} refresh={refresh} say={say} />;
  return (
    <div className="sim-etsy">
      <header className="sim-etsy__header">
        <a className="sim-etsy__title" href="/messages" onClick={onLink("/messages")}>
          Messages
        </a>
      </header>
      {page.kind === "conversation" ? (
        <ConversationPage receipt={page.receipt} overview={overview} refresh={refresh} say={say} />
      ) : (
        <InboxPage overview={overview} refresh={refresh} say={say} />
      )}
    </div>
  );
}
