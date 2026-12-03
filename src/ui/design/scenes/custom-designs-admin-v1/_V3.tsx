import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { type ReactNode, useLayoutEffect } from "react";
import { useIsPhone } from "../../../src/phone/usePhone";
import {
  KIE_OK,
  type Kittl,
  MESSAGES,
  type MessageKind,
  POLICY,
  PRINT_FILES,
  PROVIDER_ORDERS,
  RUNS,
  type T3State,
  UPSCALERS,
  belowReserve,
  message,
  perDay,
} from "./_fixtures";
import {
  AdminChrome,
  MessageEditor,
  MessagePreview,
  ReserveMeter,
  Row,
  Seg,
  ToneIcon,
  UnitInput,
  usd,
} from "./_parts";
import { T3Block } from "./_T3";

type Tab = "orders" | "agent" | "print" | "messages";

/** Direction 3, Tabs: four short pages under one heading. Each fits a screen; a tab that
 * needs you carries the warning. */
export function Tabs({
  tab,
  t3,
  kittl,
  pickerOpen = false,
  selected = "reminder",
  mode = "preview",
}: {
  tab: Tab;
  t3: T3State;
  kittl: Kittl;
  pickerOpen?: boolean;
  selected?: MessageKind;
  mode?: "preview" | "edit";
}) {
  useLayoutEffect(() => {
    const list = document.querySelector<HTMLElement>(".cda-tabs");
    const on = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list && on) list.scrollLeft = on.offsetLeft - list.offsetLeft - 12;
  }, [tab]);
  const agentTone = t3.kind !== "ready" ? "bad" : belowReserve(kittl) ? "warn" : null;
  const tabs: { id: Tab; label: string; extra?: ReactNode }[] = [
    { id: "orders", label: "Orders" },
    { id: "agent", label: "Design agent", extra: agentTone && <ToneIcon tone={agentTone} size={15} /> },
    { id: "print", label: "Print files" },
    { id: "messages", label: "Buyer messages", extra: <span className="cda-tab__count">{MESSAGES.length}</span> },
  ];
  return (
    <AdminChrome>
      <div className="cda-head">
        <div>
          <h2 className="cda-head__title">Custom designs</h2>
          <p className="cda-head__lede">How custom orders run. A change applies from the next proof.</p>
        </div>
      </div>
      <div className="cda-tabs" role="tablist" aria-label="Custom designs">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className="cda-tab">
            {t.label}
            {t.extra}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "orders" && <OrdersTab />}
        {tab === "agent" && <AgentTab t3={t3} kittl={kittl} pickerOpen={pickerOpen} />}
        {tab === "print" && <PrintTab />}
        {tab === "messages" && <MessagesTab selected={selected} mode={mode} />}
      </div>
    </AdminChrome>
  );
}

function OrdersTab() {
  const p = POLICY;
  return (
    <div className="cda-tabpanel-grid">
      <section className="cda-card" aria-label="Order settings">
        <div className="cda-rows">
          <Row name="Reply within" hint="Stated in every proof.">
            <UnitInput label="Reply within, hours" value={String(p.replyWithinHours)} unit="hours" width={3} />
          </Row>
          <Row name="Print anyway after" hint="Never shown to the buyer.">
            <UnitInput label="Print anyway after, hours" value={String(p.printAnywayAfterHours)} unit="hours" width={3} />
          </Row>
          <Row name="Free revisions">
            <UnitInput label="Free revisions" value={String(p.freeRevisions)} unit="revisions" width={2} />
          </Row>
          <Row name="Extra revision price" hint="US dollars. Empty says “a small fee”.">
            <UnitInput label="Extra revision price, US dollars" value={p.extraRevisionPrice!.toFixed(2)} prefix="$" width={5} />
          </Row>
          <Row name="Processing time" hint="The Etsy profile custom listings use.">
            <span className="cda-readonly">
              {p.processing.minDays} to {p.processing.maxDays} business days
            </span>
          </Row>
        </div>
      </section>
      <section className="cda-card" aria-labelledby="v3-flow">
        <div className="cda-card__head">
          <h3 className="cda-card__title" id="v3-flow">
            How an order goes
          </h3>
        </div>
        <ol className="cda-flow">
          <li>
            <strong>Proof sent</strong>
            <span>The buyer is asked to reply within {p.replyWithinHours} hours.</span>
          </li>
          <li>
            <strong>After {p.replyWithinHours} hours, no reply</strong>
            <span>A reminder is drafted for you to send.</span>
          </li>
          <li>
            <strong>After {p.printAnywayAfterHours} hours, still no reply</strong>
            <span>The latest proof prints, and a printing notice is drafted.</span>
          </li>
        </ol>
        <h4 className="cda-card__sub" style={{ marginBottom: 8 }}>
          Revisions
        </h4>
        <div className="cda-rev" aria-label="Revisions and their price">
          {Array.from({ length: p.freeRevisions }, (_, i) => (
            <span key={i} className="cda-rev__step">
              Revision {i + 1}
              <small>Free</small>
            </span>
          ))}
          <span className="cda-rev__step">
            Revision {p.freeRevisions + 1}
            <small>Free, with a note that more cost extra</small>
          </span>
          <span className="cda-rev__step cda-rev__step--paid">
            Then
            <small>{usd(p.extraRevisionPrice!)} each, by Etsy custom order</small>
          </span>
        </div>
      </section>
    </div>
  );
}

function AgentTab({ t3, kittl, pickerOpen }: { t3: T3State; kittl: Kittl; pickerOpen: boolean }) {
  const low = belowReserve(kittl);
  return (
    <div className="cda-tabpanel-grid">
      <div>
        <section className="cda-card" aria-labelledby="v3-t3">
          <div className="cda-card__head">
            <h3 className="cda-card__title" id="v3-t3">
              T3 project
            </h3>
            <span className="cda-card__aside">Where design runs start</span>
          </div>
          <div style={{ marginTop: 8, minHeight: pickerOpen ? 250 : undefined }}>
            <T3Block state={t3} pickerOpen={pickerOpen} />
          </div>
        </section>
        <section className="cda-card" aria-labelledby="v3-runs">
          <div className="cda-card__head">
            <h3 className="cda-card__title" id="v3-runs">
              Each design run
            </h3>
          </div>
          <div className="cda-rows">
            <Row name="Runs at once" hint="Raise it once parallel T3 runs are proven.">
              <UnitInput label="Runs at once" value={String(RUNS.atOnce)} unit="run" width={2} />
            </Row>
            <Row name="Time limit">
              <UnitInput label="Time limit, minutes" value={String(RUNS.timeLimitMinutes)} unit="minutes" width={3} />
            </Row>
            <Row name="Images per run" hint="The editor can change it for one run.">
              <UnitInput label="Images per run" value={String(RUNS.generationsPerRun)} unit="images" width={2} />
            </Row>
            <Row name="Spend per run">
              <UnitInput label="Spend per run, US dollars" value={RUNS.spendPerRun.toFixed(2)} prefix="$" width={4} />
            </Row>
          </div>
        </section>
      </div>
      <section className="cda-card" aria-labelledby="v3-providers">
        <div className="cda-card__head">
          <h3 className="cda-card__title" id="v3-providers">
            Image providers
          </h3>
        </div>
        <div className="cda-rows">
          <Row name="Order" hint="The next is tried when one runs out of credits." stack>
            <Seg label="Provider order" value="kittl,kie" options={PROVIDER_ORDERS} />
          </Row>
        </div>
        <div className="cda-balance">
          <div className="cda-balance__item">
            <div className="cda-balance__top">
              <span className="cda-provider__name">Kittl</span>
              <span className="cda-status">
                <ToneIcon tone={low ? "warn" : "ok"} size={14} />
                {low ? "Kie goes first today" : "Goes first"}
              </span>
            </div>
            <span className="cda-num" style={{ fontSize: 14 }}>
              <strong>{kittl.creditsLeft}</strong> credits left · {perDay(kittl)} a day until {kittl.renewsOn}
            </span>
            <ReserveMeter kittl={kittl} />
            <span className="cda-inline" style={{ marginTop: 4 }}>
              Keep
              <UnitInput label="Kittl credits kept a day" value={String(kittl.reservePerDay)} unit="a day" width={3} />
              for using Kittl yourself.
            </span>
          </div>
          <div className="cda-balance__item">
            <div className="cda-balance__top">
              <span className="cda-provider__name">Kie</span>
              <span className="cda-status">
                <ToneIcon tone="ok" size={14} />
                Connected
              </span>
            </div>
            <span className="cda-num" style={{ fontSize: 14 }}>
              <strong>{KIE_OK.credits?.toLocaleString("en-US")}</strong> credits left · key in the workspace .env
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

function PrintTab() {
  return (
    <section className="cda-card" aria-label="Print files">
      <div className="cda-rows">
        {UPSCALERS.map((u) => (
          <Row key={u.value} name={u.label} hint={u.hint}>
            <span className={u.value === PRINT_FILES.upscaler ? "sa-radio is-on" : "sa-radio"} />
          </Row>
        ))}
        <Row name="Semi-transparent pixels" hint="The most a print file may have. Engraving styles read 1.2 to 1.8%.">
          <UnitInput label="Semi-transparent share, percent" value={String(PRINT_FILES.semiTransparentPercent)} unit="%" width={3} />
        </Row>
      </div>
    </section>
  );
}

function MessagesTab({ selected, mode }: { selected: MessageKind; mode: "preview" | "edit" }) {
  const isPhone = useIsPhone();
  const m = message(selected);
  const detail = (
    <div className="cda-md__detail cda-card" style={{ marginBottom: 0 }}>
      {isPhone && (
        <button type="button" className="btn btn-ghost cda-reset" style={{ justifySelf: "start" }}>
          <CaretLeftIcon size={14} /> All messages
        </button>
      )}
      <div className="cda-card__head" style={{ flexWrap: "wrap" }}>
        <div>
          <h3 className="cda-card__title">
            {m.title} {m.edited && <span className="cda-edited">Edited</span>}
          </h3>
          <span className="cda-muted" style={{ fontSize: 13.5 }}>
            Drafted when: {m.when.charAt(0).toLowerCase() + m.when.slice(1)}
          </span>
        </div>
        <Seg
          label="View"
          value={mode}
          options={[
            { value: "preview", label: "Preview" },
            { value: "edit", label: "Edit" },
          ]}
        />
      </div>
      {mode === "preview" ? (
        <MessagePreview message={m} label={null} />
      ) : (
        <div className="cda-md__split">
          <MessageEditor message={m} rows={15} />
          <MessagePreview message={m} compact />
        </div>
      )}
    </div>
  );
  if (isPhone) return detail;
  return (
    <div className="cda-md">
      <ol className="cda-md__list" role="listbox" aria-label="Buyer messages">
        {MESSAGES.map((item, index) => (
          <li key={item.kind} role="option" aria-selected={item.kind === selected} className="cda-md__item">
            <span className="cda-md__step">{index + 1}</span>
            <span className="cda-md__title">
              {item.title}
              {item.edited && <span className="cda-edited">Edited</span>}
            </span>
            <span className="cda-md__when">{item.when}</span>
          </li>
        ))}
      </ol>
      {detail}
    </div>
  );
}
