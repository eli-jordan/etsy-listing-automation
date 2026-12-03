import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { FolderSimpleIcon } from "@phosphor-icons/react/dist/csr/FolderSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  KIE_OK,
  KITTL_LOW,
  POLICY,
  PROVIDER_ORDERS,
  type ProviderOrder,
  RUNS,
  T3_GAPS,
  T3_PROJECTS,
} from "./_fixtures";
import { AdminChrome, ReserveMeter, Row, Seg, type Tone, ToneIcon, UnitInput, usd } from "./_parts";

/* Direction 3 as one clickable frame. Everything a click changes is state here: the tabs,
   the order policy (the timeline and revision prices follow it), the T3 project from none
   to set up, and the provider order and Kittl reserve. Print files keep their defaults, and
   buyer messages moved to each custom listing (listing-buyer-messages). */

type Tab = "orders" | "agent";
type T3Step = "none" | "gaps" | "setting-up" | "ready";

/** Where the prototype starts; review shots open it part-way through. */
export type Start = { tab?: Tab; t3?: T3Step };

export function V3Prototype({ start = {} }: { start?: Start }) {
  const [tab, setTab] = useState<Tab>(start.tab ?? "orders");
  const [t3, setT3] = useState<T3Step>(start.t3 ?? "none");
  const [reserve, setReserve] = useState(KITTL_LOW.reservePerDay);
  const kittlPerDay = Math.floor(KITTL_LOW.creditsLeft / KITTL_LOW.daysToRenewal);
  const kittlLow = kittlPerDay < reserve;
  const agentTone: Tone | null = t3 !== "ready" ? "bad" : kittlLow ? "warn" : null;

  const tabs: { id: Tab; label: string; extra?: ReactNode }[] = [
    { id: "orders", label: "Orders" },
    { id: "agent", label: "Design agent", extra: agentTone && <ToneIcon tone={agentTone} size={15} /> },
  ];

  const tabList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const on = tabList.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (tabList.current && on && tabList.current.scrollWidth > tabList.current.clientWidth)
      tabList.current.scrollLeft = on.offsetLeft - tabList.current.offsetLeft - 12;
  }, [tab]);

  return (
    <AdminChrome wide>
      <div className="cda-head">
        <div>
          <h2 className="cda-head__title">Custom designs</h2>
          <p className="cda-head__lede">
            How custom orders run. A change applies from the next proof. Buyer messages are set on each custom
            listing.
          </p>
        </div>
      </div>
      <div className="cda-tabs" role="tablist" aria-label="Custom designs" ref={tabList}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === tab}
            className="cda-tab"
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.extra}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "orders" && <OrdersTab />}
        {tab === "agent" && (
          <AgentTab t3={t3} onT3={setT3} reserve={reserve} onReserve={setReserve} perDay={kittlPerDay} />
        )}
      </div>
    </AdminChrome>
  );
}

/* ── fields ──────────────────────────────────────────────────────────────────── */

function NumField({
  label,
  value,
  onChange,
  unit,
  prefix,
  width = 3,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  unit?: string;
  prefix?: string;
  width?: number;
  invalid?: boolean;
}) {
  return (
    <span className={invalid ? "cda-unit cda-unit--invalid" : "cda-unit"}>
      {prefix && <span className="cda-unit__affix">{prefix}</span>}
      <input
        className="cda-unit__input"
        value={value}
        aria-label={label}
        aria-invalid={invalid || undefined}
        inputMode="decimal"
        style={{ width: `${width + 1}ch` }}
        onChange={(event) => onChange(event.target.value)}
      />
      {unit && <span className="cda-unit__affix">{unit}</span>}
    </span>
  );
}

const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null);

/* ── Orders ──────────────────────────────────────────────────────────────────── */

function OrdersTab() {
  const [reply, setReply] = useState(String(POLICY.replyWithinHours));
  const [printAfter, setPrintAfter] = useState(String(POLICY.printAnywayAfterHours));
  const [free, setFree] = useState(String(POLICY.freeRevisions));
  const [price, setPrice] = useState(POLICY.extraRevisionPrice!.toFixed(2));
  const r = whole(reply);
  const pa = whole(printAfter);
  const f = whole(free);
  const priceValue = /^\d+(\.\d{1,2})?$/.test(price.trim()) ? Number(price) : null;
  const priceText = price.trim() === "" ? "a small fee" : priceValue ? usd(priceValue) : "…";
  const printError =
    r !== null && pa !== null && pa < r ? `At least the reply time (${r} hours), so nothing prints before the buyer could reply.` : undefined;
  const freeCount = Math.min(f ?? 0, 6);
  return (
    <div className="cda-tabpanel-grid">
      <section className="cda-card" aria-label="Order settings">
        <div className="cda-rows">
          <Row name="Reply within" hint="Stated in every proof.">
            <NumField label="Reply within, hours" value={reply} onChange={setReply} unit="hours" invalid={r === null} />
          </Row>
          <Row name="Print anyway after" hint="Never shown to the buyer." error={printError}>
            <NumField
              label="Print anyway after, hours"
              value={printAfter}
              onChange={setPrintAfter}
              unit="hours"
              invalid={pa === null || Boolean(printError)}
            />
          </Row>
          <Row name="Free revisions">
            <NumField
              label="Free revisions"
              value={free}
              onChange={setFree}
              unit={f === 1 ? "revision" : "revisions"}
              width={2}
              invalid={f === null}
            />
          </Row>
          <Row name="Extra revision price" hint="US dollars. Empty says “a small fee”.">
            <NumField
              label="Extra revision price, US dollars"
              value={price}
              onChange={setPrice}
              prefix="$"
              width={5}
              invalid={price.trim() !== "" && !priceValue}
            />
          </Row>
          <Row name="Processing time" hint="The Etsy profile custom listings use.">
            <span className="cda-readonly">
              {POLICY.processing.minDays} to {POLICY.processing.maxDays} business days
            </span>
          </Row>
        </div>
      </section>
      <section className="cda-card" aria-labelledby="v3p-flow">
        <div className="cda-card__head">
          <h3 className="cda-card__title" id="v3p-flow">
            How an order goes
          </h3>
        </div>
        <ol className="cda-flow">
          <li>
            <strong>Proof sent</strong>
            <span>The buyer is asked to reply within {r ?? "…"} hours.</span>
          </li>
          <li>
            <strong>After {r ?? "…"} hours, no reply</strong>
            <span>A reminder is drafted for you to send.</span>
          </li>
          <li>
            <strong>After {pa ?? "…"} hours, still no reply</strong>
            <span>The latest proof prints, and a printing notice is drafted.</span>
          </li>
        </ol>
        <h4 className="cda-card__sub" style={{ marginBottom: 8 }}>
          Revisions
        </h4>
        <div className="cda-rev" aria-label="Revisions and their price">
          {Array.from({ length: freeCount }, (_, i) => (
            <span key={i} className="cda-rev__step">
              Revision {i + 1}
              <small>Free</small>
            </span>
          ))}
          <span className="cda-rev__step">
            Revision {freeCount + 1}
            <small>Free, with a note that more cost extra</small>
          </span>
          <span className="cda-rev__step cda-rev__step--paid">
            Then
            <small>{priceText} each, by Etsy custom order</small>
          </span>
        </div>
      </section>
    </div>
  );
}

/* ── Design agent ────────────────────────────────────────────────────────────── */

function AgentTab({
  t3,
  onT3,
  reserve,
  onReserve,
  perDay,
}: {
  t3: T3Step;
  onT3: (step: T3Step) => void;
  reserve: number;
  onReserve: (value: number) => void;
  perDay: number;
}) {
  const [order, setOrder] = useState<ProviderOrder>("kittl,kie");
  const [reserveText, setReserveText] = useState(String(reserve));
  const kittl = { ...KITTL_LOW, reservePerDay: reserve };
  const low = perDay < reserve;
  const kittlFirst = order === "kittl,kie";
  return (
    <div className="cda-tabpanel-grid">
      <div>
        <section className="cda-card" aria-labelledby="v3p-t3">
          <div className="cda-card__head">
            <h3 className="cda-card__title" id="v3p-t3">
              T3 project
            </h3>
            <span className="cda-card__aside">Where design runs start</span>
          </div>
          <div style={{ marginTop: 8 }}>
            <T3Card step={t3} onStep={onT3} />
          </div>
        </section>
        <section className="cda-card" aria-labelledby="v3p-runs">
          <div className="cda-card__head">
            <h3 className="cda-card__title" id="v3p-runs">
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
      <section className="cda-card" aria-labelledby="v3p-providers">
        <div className="cda-card__head">
          <h3 className="cda-card__title" id="v3p-providers">
            Image providers
          </h3>
        </div>
        <div className="cda-rows">
          <Row name="Order" hint="The next is tried when one runs out of credits." stack>
            <Seg<ProviderOrder> label="Provider order" value={order} options={PROVIDER_ORDERS} onChange={setOrder} />
          </Row>
        </div>
        <div className="cda-balance">
          {order !== "kie" && (
            <div className="cda-balance__item">
              <div className="cda-balance__top">
                <span className="cda-provider__name">Kittl</span>
                <span className="cda-status">
                  {kittlFirst && low ? (
                    <>
                      <ToneIcon tone="warn" size={14} /> Kie goes first today
                    </>
                  ) : (
                    <>
                      <ToneIcon tone="ok" size={14} /> {kittlFirst || order === "kittl" ? "Goes first" : "Second"}
                    </>
                  )}
                </span>
              </div>
              <span className="cda-num" style={{ fontSize: 14 }}>
                <strong>{KITTL_LOW.creditsLeft}</strong> credits left · {perDay} a day until {KITTL_LOW.renewsOn}
              </span>
              {kittlFirst && (
                <>
                  <ReserveMeter kittl={kittl} />
                  <span className="cda-inline" style={{ marginTop: 4 }}>
                    Keep
                    <NumField
                      label="Kittl credits kept a day"
                      value={reserveText}
                      onChange={(text) => {
                        setReserveText(text);
                        const value = whole(text);
                        if (value !== null) onReserve(value);
                      }}
                      unit="a day"
                      invalid={whole(reserveText) === null}
                    />
                    for using Kittl yourself. 0 turns it off.
                  </span>
                </>
              )}
            </div>
          )}
          {order !== "kittl" && (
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
          )}
        </div>
      </section>
    </div>
  );
}

/** The T3 project from nothing chosen, through Set up, to ready. */
function T3Card({ step, onStep }: { step: T3Step; onStep: (step: T3Step) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  useEffect(() => {
    if (step !== "setting-up") return;
    const timer = window.setTimeout(() => onStep("ready"), 1100);
    return () => window.clearTimeout(timer);
  }, [step, onStep]);

  const project = T3_PROJECTS[0];
  if (step === "none")
    return (
      <div className="cda-t3" ref={root}>
        <div className="cda-picker">
          <button
            type="button"
            className="cda-picker__trigger"
            aria-haspopup="listbox"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <FolderSimpleIcon size={20} />
            <span style={{ flex: 1 }} className="cda-muted">
              Choose a T3 project
            </span>
            <CaretDownIcon size={16} />
          </button>
          {open && (
            <ul className="cda-picker__menu" role="listbox" aria-label="T3 projects">
              {T3_PROJECTS.map((p) => (
                <li key={p.id} role="option" aria-selected={false} aria-disabled={!p.atWorkspace}>
                  <button
                    type="button"
                    className="cda-picker__option"
                    style={{ width: "100%", border: 0, background: "transparent", font: "inherit", color: "inherit", textAlign: "left" }}
                    disabled={!p.atWorkspace}
                    onClick={() => {
                      setOpen(false);
                      onStep("gaps");
                    }}
                  >
                    <FolderSimpleIcon size={18} />
                    <div>
                      <span className="cda-t3__name">{p.title}</span>
                      <span className="cda-t3__root">{p.atWorkspace ? p.root : `${p.root} · not your workspace`}</span>
                    </div>
                    {p.atWorkspace && (
                      <span className="tag tag-accent-2">
                        <CheckIcon size={11} style={{ marginRight: 4 }} />
                        Your workspace
                      </span>
                    )}
                  </button>
                </li>
              ))}
              <li className="cda-picker__sep" role="presentation" />
              <li role="option" aria-selected={false}>
                <button
                  type="button"
                  className="cda-picker__option cda-picker__new"
                  style={{ width: "100%", border: 0, background: "transparent", font: "inherit", textAlign: "left" }}
                  onClick={() => {
                    setOpen(false);
                    onStep("gaps");
                  }}
                >
                  <PlusIcon size={18} />
                  <div>Create a T3 project for this workspace</div>
                </button>
              </li>
            </ul>
          )}
        </div>
        {!open && (
          <span className="cda-row__hint">
            Pick the T3 Code project rooted at your workspace, or create one. Design runs can't start until then.
          </span>
        )}
      </div>
    );

  const ready = step === "ready";
  return (
    <div className="cda-t3">
      <div className="cda-t3__project">
        <FolderSimpleIcon size={20} />
        <div>
          <span className="cda-t3__name">{project.title}</span>
          <span className="cda-t3__root">{project.root}</span>
        </div>
        <span className="cda-status" role="status">
          {step === "setting-up" ? (
            <>
              <CircleNotchIcon size={16} className="adm-spin" /> Setting up…
            </>
          ) : (
            <>
              <ToneIcon tone={ready ? "ok" : "warn"} />
              {ready ? "Ready" : "Needs setup"}
            </>
          )}
        </span>
        <button type="button" className="btn btn-ghost" onClick={() => onStep("none")}>
          Change
        </button>
      </div>
      {ready ? (
        <span className="cda-row__hint">Design runs find the skill, the repo, etsy-listings, t3 and this app.</span>
      ) : (
        <div style={{ display: "flex", gap: 16, alignItems: "flex-end", justifyContent: "space-between" }}>
          <ul className="cda-gaps">
            {T3_GAPS.kind === "gaps" &&
              T3_GAPS.gaps.map((gap) => (
                <li key={gap.key}>
                  <ToneIcon tone="warn" size={14} />
                  {gap.message}
                </li>
              ))}
          </ul>
          <button
            type="button"
            className="btn btn-primary"
            disabled={step === "setting-up"}
            onClick={() => onStep("setting-up")}
          >
            Set up
          </button>
        </div>
      )}
    </div>
  );
}
