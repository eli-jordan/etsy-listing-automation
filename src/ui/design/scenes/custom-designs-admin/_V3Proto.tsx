import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { FileTextIcon } from "@phosphor-icons/react/dist/csr/FileText";
import { FolderSimpleIcon } from "@phosphor-icons/react/dist/csr/FolderSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useIsPhone } from "../../../src/phone/usePhone";
import {
  COMMON_COPY,
  type CopyFile,
  DEFAULT_REFS,
  KIE_OK,
  KITTL_LOW,
  MESSAGES,
  type MessageKind,
  PLACEHOLDERS,
  POLICY,
  PRINT_FILES,
  PROVIDER_ORDERS,
  type ProviderOrder,
  RUNS,
  SAMPLE_ORDERS,
  T3_GAPS,
  T3_PROJECTS,
  UPSCALERS,
  type Upscaler,
} from "./_fixtures";
import { AdminChrome, ReserveMeter, Row, Seg, type Tone, ToneIcon, UnitInput, usd } from "./_parts";

/* Direction 3 as one clickable frame. Everything a click changes is state here: the tabs,
   the order policy (the timeline and revision prices follow it), the T3 project from none
   to set up, the provider order and Kittl reserve, and the buyer messages with their
   common-copy files. */

type Tab = "orders" | "agent" | "print" | "messages";
type T3Step = "none" | "gaps" | "setting-up" | "ready";

/** Where the prototype starts; review shots open it part-way through. */
export type Start = { tab?: Tab; t3?: T3Step; mode?: "preview" | "edit"; selected?: MessageKind; filePicker?: boolean };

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
    { id: "print", label: "Print files" },
    { id: "messages", label: "Buyer messages", extra: <span className="cda-tab__count">{MESSAGES.length}</span> },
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
          <p className="cda-head__lede">How custom orders run. A change applies from the next proof.</p>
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
        {tab === "print" && <PrintTab />}
        {tab === "messages" && <MessagesTab start={start} />}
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
            <Seg label="Provider order" value={order} options={PROVIDER_ORDERS} onChange={setOrder} />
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

/* ── Print files ─────────────────────────────────────────────────────────────── */

function PrintTab() {
  const [upscaler, setUpscaler] = useState<Upscaler>(PRINT_FILES.upscaler);
  return (
    <div className="cda-tabpanel-grid">
      <section className="cda-card" aria-labelledby="v3p-print">
        <div className="cda-card__head">
          <h3 className="cda-card__title" id="v3p-print">
            Upscaler
          </h3>
        </div>
        <div className="cda-rows" role="radiogroup" aria-label="Upscaler">
          {UPSCALERS.map((u) => (
            <button
              key={u.value}
              type="button"
              role="radio"
              aria-checked={u.value === upscaler}
              className="cda-row cda-choice"
              onClick={() => setUpscaler(u.value)}
            >
              <span className="cda-row__text">
                <span className="cda-row__name">{u.label}</span>
                <span className="cda-row__hint">{u.hint}</span>
              </span>
              <span className={u.value === upscaler ? "sa-radio is-on" : "sa-radio"} />
            </button>
          ))}
        </div>
      </section>
      <section className="cda-card" aria-labelledby="v3p-semi">
        <div className="cda-card__head">
          <h3 className="cda-card__title" id="v3p-semi">
            Print file check
          </h3>
        </div>
        <div className="cda-rows">
          <Row name="Semi-transparent pixels" hint="The most a print file may have. Engraving styles read 1.2 to 1.8%.">
            <UnitInput label="Semi-transparent share, percent" value={String(PRINT_FILES.semiTransparentPercent)} prefix="up to" unit="%" width={3} />
          </Row>
        </div>
      </section>
    </div>
  );
}

/* ── Buyer messages ──────────────────────────────────────────────────────────── */

/** A template filled from a sample order: a line whose placeholder is empty is left out,
 * as the app does (design.md, *Buyer messages*). */
function fill(body: string, values: Record<string, string>) {
  const lines = body.split("\n");
  const kept: string[] = [];
  let dropped = 0;
  for (const line of lines) {
    const keys = [...line.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]);
    if (keys.some((key) => (values[key] ?? "") === "")) {
      dropped += 1;
      continue;
    }
    if (line.trim() === "" && kept.length > 0 && kept[kept.length - 1].trim() === "") continue;
    kept.push(line);
  }
  return { lines: kept, dropped };
}

function Filled({ body, values }: { body: string; values: Record<string, string> }) {
  const { lines, dropped } = fill(body, values);
  return (
    <>
      <div className="cda-bubble">
        <p className="cda-filled">
          {lines.join("\n").split(/(\{[a-z_]+\})/g).map((part, index) => {
            const key = /^\{([a-z_]+)\}$/.exec(part)?.[1];
            if (!key) return part;
            return (
              <mark key={index} className="cda-fill" title={`{${key}}`}>
                {values[key] ?? part}
              </mark>
            );
          })}
        </p>
      </div>
      {dropped > 0 && (
        <span className="cda-row__hint">
          {dropped === 1 ? "1 line" : `${dropped} lines`} left out: this order has no value for it.
        </span>
      )}
    </>
  );
}

type SaveState = "idle" | "unsaved" | "saving" | "saved";

function MessagesTab({ start }: { start: Start }) {
  const isPhone = useIsPhone();
  const [files, setFiles] = useState<Record<string, CopyFile>>(() =>
    Object.fromEntries(COMMON_COPY.map((file) => [file.ref, file])),
  );
  const [refs, setRefs] = useState<Record<MessageKind, string>>(DEFAULT_REFS);
  const [selected, setSelected] = useState<MessageKind>(start.selected ?? "proof");
  const [mode, setMode] = useState<"preview" | "edit">(start.mode ?? "preview");
  const [sampleId, setSampleId] = useState(SAMPLE_ORDERS[0].id);
  const [save, setSave] = useState<SaveState>("idle");
  const [phoneDetail, setPhoneDetail] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const message = MESSAGES.find((m) => m.kind === selected)!;
  const file = files[refs[selected]];
  const sample = SAMPLE_ORDERS.find((s) => s.id === sampleId)!;
  const sharedWith = MESSAGES.filter((m) => m.kind !== selected && refs[m.kind] === file.ref);
  const edited = file.defaultBody !== undefined && file.body !== file.defaultBody;

  useEffect(() => {
    if (save !== "saving") return;
    const timer = window.setTimeout(() => setSave("saved"), 500);
    return () => window.clearTimeout(timer);
  }, [save]);

  const setBody = (body: string) => {
    setFiles((all) => ({ ...all, [file.ref]: { ...all[file.ref], body } }));
    setSave("unsaved");
  };
  const insert = (key: string) => {
    const el = textarea.current;
    const token = `{${key}}`;
    const start = el?.selectionStart ?? file.body.length;
    const end = el?.selectionEnd ?? start;
    setBody(file.body.slice(0, start) + token + file.body.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
    setSave("saving");
  };
  const pick = (ref: string) => {
    setRefs((all) => ({ ...all, [selected]: ref }));
    setSave("saved");
  };
  const newFile = () => {
    let n = 2;
    while (files[`common-copy/buyer-message-${selected}-${n}.md`]) n += 1;
    const ref = `common-copy/buyer-message-${selected}-${n}.md`;
    setFiles((all) => ({
      ...all,
      [ref]: { ref, title: `${file.title} (copy)`, summary: "", targets: ["buyer-message"], body: file.body },
    }));
    setRefs((all) => ({ ...all, [selected]: ref }));
    setMode("edit");
    setSave("saved");
  };
  const choose = (kind: MessageKind) => {
    setSelected(kind);
    setSave("idle");
    setPhoneDetail(true);
  };

  const list = (
    <ol className="cda-md__list" role="listbox" aria-label="Buyer messages">
      {MESSAGES.map((item, index) => {
        const itemFile = files[refs[item.kind]];
        const itemEdited = itemFile.defaultBody !== undefined && itemFile.body !== itemFile.defaultBody;
        const custom = refs[item.kind] !== DEFAULT_REFS[item.kind];
        return (
          <li key={item.kind} role="option" aria-selected={!isPhone && item.kind === selected}>
            <button type="button" className="cda-md__item cda-md__btn" aria-current={!isPhone && item.kind === selected} onClick={() => choose(item.kind)}>
              <span className="cda-md__step">{index + 1}</span>
              <span className="cda-md__title">
                {item.title}
                {itemEdited && <span className="cda-edited">Edited</span>}
              </span>
              <span className="cda-md__when">{custom ? `Uses ${itemFile.title}` : item.when}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );

  const detail = (
    <div className="cda-md__detail cda-card" style={{ marginBottom: 0 }}>
      {isPhone && (
        <button type="button" className="btn btn-ghost cda-reset" style={{ justifySelf: "start" }} onClick={() => setPhoneDetail(false)}>
          <CaretLeftIcon size={14} /> All messages
        </button>
      )}
      <div className="cda-card__head">
        <div>
          <h3 className="cda-card__title">
            {message.title} {edited && <span className="cda-edited">Edited</span>}
          </h3>
          <span className="cda-muted" style={{ fontSize: 13.5 }}>
            Drafted when {message.when.charAt(0).toLowerCase() + message.when.slice(1)}
          </span>
        </div>
        <Seg
          label="View"
          value={mode}
          options={[
            { value: "preview", label: "Preview" },
            { value: "edit", label: "Edit" },
          ]}
          onChange={setMode}
        />
      </div>
      <div className="cda-file-row">
        <span className="cda-file-row__label">Text from</span>
        <CopyFilePicker
          files={Object.values(files)}
          value={file.ref}
          onPick={pick}
          onNew={newFile}
          startOpen={start.filePicker}
        />
      </div>
      {sharedWith.length > 0 && (
        <span className="cda-row__hint">
          {sharedWith.map((m) => m.title).join(" and ")} {sharedWith.length === 1 ? "uses" : "use"} this file too; editing
          it changes {sharedWith.length === 1 ? "both" : "all of them"}.
        </span>
      )}
      {mode === "preview" ? (
        <div className="cda-preview">
          <div className="cda-preview__head">
            <span>As {sample.label.split(" · ")[0]} would read it</span>
            <Seg
              label="Sample order"
              value={sampleId}
              options={SAMPLE_ORDERS.map((s) => ({ value: s.id, label: s.label }))}
              onChange={setSampleId}
            />
          </div>
          <Filled body={file.body} values={sample.values} />
        </div>
      ) : (
        <div className="cda-md__split">
          <div className="cda-editor">
            <div className="cda-chips" role="group" aria-label="Insert a placeholder">
              <span className="cda-chips__label">Insert</span>
              {PLACEHOLDERS.map((p) => (
                <button key={p.key} type="button" className="cda-chip" title={`{${p.key}}`} onClick={() => insert(p.key)}>
                  {p.label}
                </button>
              ))}
            </div>
            <textarea
              ref={textarea}
              className="input cda-editor__text"
              aria-label={`${file.title} text`}
              rows={15}
              value={file.body}
              onChange={(event) => setBody(event.target.value)}
              onBlur={() => save === "unsaved" && setSave("saving")}
            />
            <div className="cda-editor__foot">
              <span className="cda-file">{file.ref}</span>
              {file.defaultBody !== undefined && (
                <button type="button" className="btn btn-ghost cda-reset" disabled={!edited} onClick={() => {
                  setBody(file.defaultBody!);
                  setSave("saving");
                }}>
                  <ArrowCounterClockwiseIcon size={14} /> Reset to default
                </button>
              )}
              <SaveTag state={save} />
            </div>
          </div>
          <div className="cda-preview">
            <div className="cda-preview__head">
              <span>Preview</span>
              <Seg
                label="Sample order"
                value={sampleId}
                options={SAMPLE_ORDERS.map((s) => ({ value: s.id, label: s.label }))}
                onChange={setSampleId}
              />
            </div>
            <Filled body={file.body} values={sample.values} />
          </div>
        </div>
      )}
    </div>
  );

  if (isPhone) return phoneDetail ? detail : list;
  return (
    <div className="cda-md">
      {list}
      {detail}
    </div>
  );
}

function SaveTag({ state }: { state: SaveState }) {
  if (state === "saving")
    return (
      <span className="adm-save adm-save--saving" role="status">
        <CircleNotchIcon size={14} className="adm-spin" /> Saving…
      </span>
    );
  if (state === "saved")
    return (
      <span className="adm-save adm-save--ok" role="status">
        <CheckCircleIcon size={14} /> Saved
      </span>
    );
  if (state === "unsaved")
    return (
      <span className="adm-save adm-save--saving" role="status">
        Saves when you leave the text
      </span>
    );
  return <span role="status" />;
}

/** Searchable list of common-copy files, as the description source picker on a listing:
 * message files first, then description snippets, then a new file from this text. */
function CopyFilePicker({
  files,
  value,
  onPick,
  onNew,
  startOpen = false,
}: {
  files: CopyFile[];
  value: string;
  onPick: (ref: string) => void;
  onNew: () => void;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = files.find((f) => f.ref === value)!;
  const term = query.trim().toLowerCase();
  const matches = files.filter((f) => [f.title, f.summary, f.ref].some((t) => t.toLowerCase().includes(term)));
  const messages = matches.filter((f) => f.targets.includes("buyer-message"));
  const others = matches.filter((f) => !f.targets.includes("buyer-message"));

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const choose = (ref: string) => {
    onPick(ref);
    setOpen(false);
    setQuery("");
    trigger.current?.focus();
  };
  const option = (f: CopyFile) => (
    <button
      key={f.ref}
      type="button"
      role="option"
      aria-selected={f.ref === value}
      onClick={() => choose(f.ref)}
      className="cda-copy-opt"
    >
      <span className="cda-copy-opt__top">
        <strong>{f.title}</strong>
        {f.ref === value && <CheckIcon size={14} />}
      </span>
      {f.summary && <span className="cda-copy-opt__summary">{f.summary}</span>}
      <span className="description-source-picker__path">{f.ref}</span>
    </button>
  );

  return (
    <div className="description-source-picker cda-copy-picker" ref={root}>
      <button
        ref={trigger}
        className="input description-source-picker__trigger"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
      >
        <FileTextIcon size={16} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ fontWeight: 600 }}>{current.title}</strong>{" "}
          <span className="description-source-picker__path" style={{ fontSize: 12 }}>
            {current.ref}
          </span>
        </span>
        <span aria-hidden="true" className="description-source-picker__chevron" />
      </button>
      {open && (
        <div className="description-source-picker__menu">
          <input
            className="input"
            type="search"
            autoFocus
            aria-label="Search common copy"
            placeholder="Search common copy…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setOpen(false);
                trigger.current?.focus();
              }
              if (event.key === "Enter" && matches.length === 1) {
                event.preventDefault();
                choose(matches[0].ref);
              }
            }}
          />
          <div role="listbox" aria-label="Common copy files">
            {messages.length > 0 && <span className="cda-copy-group">Buyer messages</span>}
            {messages.map(option)}
            {others.length > 0 && <span className="cda-copy-group">Description snippets</span>}
            {others.map(option)}
            {matches.length === 0 && <p>No matching common copy</p>}
          </div>
          <button type="button" className="cda-copy-new" onClick={() => {
            onNew();
            setOpen(false);
            setQuery("");
          }}>
            <PlusIcon size={14} /> New file from this text
          </button>
        </div>
      )}
    </div>
  );
}
