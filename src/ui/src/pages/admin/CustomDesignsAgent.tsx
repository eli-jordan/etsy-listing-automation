import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { FolderSimpleIcon } from "@phosphor-icons/react/dist/csr/FolderSimple";
import { useRef, useState } from "react";
import type { ProviderBalances } from "../../api/providerBalances";
import type { T3ProjectStatus } from "../../api/t3Project";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { timeAgo } from "../editor/timeAgo";
import { ReserveMeter, Row, Seg, ToneIcon, UnitInput } from "./customDesignsParts";
import {
  kittlPerDay,
  kittlUnderReserve,
  PROVIDER_ORDERS,
  type ProviderChoice,
  type ProviderOrder,
  wholeOf,
  wholeProblem,
} from "./customDesignsPolicy";

// Custom designs → Design agent: the T3 project design runs start in, the image providers
// with the balances the last run saw, and each run's limits.

type CustomDesigns = WorkspaceSettings["custom_designs"];
type Changes = Record<string, unknown>;

export type T3State =
  | { kind: "checking" }
  | { kind: "shown"; status: T3ProjectStatus; busy: boolean }
  | { kind: "failed"; message: string };

export function AgentTab({
  settings,
  t3,
  onSetUp,
  balances,
  now,
  choice,
  onChoice,
  onSave,
}: {
  settings: CustomDesigns;
  t3: T3State;
  onSetUp: () => void;
  balances: ProviderBalances | null;
  now: number;
  choice: ProviderChoice;
  onChoice: (choice: ProviderChoice) => void;
  onSave: (changes: Changes) => void;
}) {
  return (
    <div className="cds-grid">
      <div>
        <section className="cds-card" aria-labelledby="cds-t3">
          <div className="cds-card__head">
            <h3 className="cds-card__title" id="cds-t3">
              T3 project
            </h3>
            <span className="cds-card__aside">Where design runs start</span>
          </div>
          <T3Card state={t3} onSetUp={onSetUp} />
        </section>
        <RunLimits settings={settings} onSave={onSave} />
      </div>
      <Providers
        choice={choice}
        onChoice={onChoice}
        balances={balances}
        now={now}
        onSave={onSave}
      />
    </div>
  );
}

/** The workspace's T3 project: ready, or what it lacks with Set up for what the app can do. */
function T3Card({ state, onSetUp }: { state: T3State; onSetUp: () => void }) {
  if (state.kind === "checking") return <p className="cds-row__hint">Checking…</p>;
  if (state.kind === "failed")
    return (
      <p className="adm-error-text" role="alert">
        {state.message}
      </p>
    );
  const { status, busy } = state;
  const fixable = status.gaps.some((gap) => gap.fixable);
  return (
    <div className="cds-t3">
      <div className="cds-t3__project">
        <FolderSimpleIcon size={20} />
        <div>
          <span className="cds-t3__name">{status.project ?? status.title}</span>
          <span className="cds-t3__root">{status.root}</span>
        </div>
        <span className="cds-status" role="status">
          {busy ? (
            <>
              <CircleNotchIcon size={16} className="adm-spin" /> Setting up…
            </>
          ) : (
            <>
              <ToneIcon tone={status.ready ? "ok" : "warn"} />
              {status.ready ? "Ready" : "Needs setup"}
            </>
          )}
        </span>
      </div>
      {status.ready ? (
        <span className="cds-row__hint">
          Design runs find the skill, the repo, etsy-listings, t3 and this app.
        </span>
      ) : (
        <div className="cds-t3__gaps">
          <ul className="cds-gaps" aria-label="Still needed">
            {status.gaps.map((gap) => (
              <li key={`${gap.key}:${gap.message}`}>
                <ToneIcon tone={gap.fixable ? "warn" : "bad"} size={14} />
                {gap.message}
              </li>
            ))}
          </ul>
          {fixable && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onSetUp}>
              Set up
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** One whole-number limit with its unit, saved on leaving it. */
function LimitRow({
  name,
  hint,
  label,
  unit,
  width,
  saved,
  min,
  onCommit,
}: {
  name: string;
  hint?: string;
  label: string;
  unit: (value: number | null) => string;
  width: number;
  saved: number;
  min: number;
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(String(saved));
  const committed = useRef(saved);
  const value = wholeOf(text, min);
  const commit = () => {
    if (value === null || value === committed.current) return;
    committed.current = value;
    onCommit(value);
  };
  return (
    <Row name={name} hint={hint} error={value === null ? wholeProblem(min) : null}>
      <UnitInput
        label={label}
        text={text}
        onText={setText}
        onBlur={commit}
        unit={unit(value)}
        width={width}
        invalid={value === null}
      />
    </Row>
  );
}

const SPEND = /^\d+(\.\d{1,2})?$/;

function RunLimits({
  settings,
  onSave,
}: {
  settings: CustomDesigns;
  onSave: (c: Changes) => void;
}) {
  const runs = settings.design_runs;
  const savedSpend = Number(settings.budget?.max_spend ?? "0.60").toFixed(2);
  const [spend, setSpend] = useState(savedSpend);
  const committedSpend = useRef(savedSpend);
  const spendValid = SPEND.test(spend.trim());
  const commitSpend = () => {
    if (!spendValid) return;
    const amount = Number(spend.trim()).toFixed(2);
    setSpend(amount);
    if (amount === committedSpend.current) return;
    committedSpend.current = amount;
    onSave({ budget: { max_spend: amount } });
  };
  return (
    <section className="cds-card" aria-labelledby="cds-runs">
      <div className="cds-card__head">
        <h3 className="cds-card__title" id="cds-runs">
          Each design run
        </h3>
      </div>
      <div className="cds-rows">
        <LimitRow
          name="Runs at once"
          hint="Raise it once parallel T3 runs are proven."
          label="Runs at once"
          unit={(n) => (n === 1 ? "run" : "runs")}
          width={2}
          saved={runs?.max_concurrent ?? 10}
          min={1}
          onCommit={(value) => onSave({ design_runs: { max_concurrent: value } })}
        />
        <LimitRow
          name="Time limit"
          label="Time limit, minutes"
          unit={(n) => (n === 1 ? "minute" : "minutes")}
          width={3}
          saved={runs?.timeout_minutes ?? 20}
          min={1}
          onCommit={(value) => onSave({ design_runs: { timeout_minutes: value } })}
        />
        <LimitRow
          name="Images per run"
          hint="The editor can change it for one run."
          label="Images per run"
          unit={(n) => (n === 1 ? "image" : "images")}
          width={2}
          saved={settings.budget?.max_generations ?? 8}
          min={1}
          onCommit={(value) => onSave({ budget: { max_generations: value } })}
        />
        <Row
          name="Spend per run"
          hint="US dollars, as Kie and Kittl bill."
          error={spendValid ? null : "An amount of 0 or more, with at most two decimals."}
        >
          <UnitInput
            label="Spend per run, US dollars"
            text={spend}
            onText={setSpend}
            onBlur={commitSpend}
            prefix="$"
            width={4}
            invalid={!spendValid}
          />
        </Row>
      </div>
    </section>
  );
}

const renewal = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function Providers({
  choice,
  onChoice,
  balances,
  now,
  onSave,
}: {
  choice: ProviderChoice;
  onChoice: (choice: ProviderChoice) => void;
  balances: ProviderBalances | null;
  now: number;
  onSave: (changes: Changes) => void;
}) {
  const { order, reserve } = choice;
  const [reserveText, setReserveText] = useState(String(reserve));
  const committedReserve = useRef(reserve);
  const reserveValue = wholeOf(reserveText, 0);
  const editReserve = (text: string) => {
    setReserveText(text);
    const value = wholeOf(text, 0);
    if (value !== null) onChoice({ order, reserve: value });
  };
  const commitReserve = () => {
    if (reserveValue === null || reserveValue === committedReserve.current) return;
    committedReserve.current = reserveValue;
    onSave({ kittl_reserve_per_day: reserveValue });
  };
  const pick = (next: ProviderOrder) => {
    onChoice({ order: next, reserve });
    onSave({ providers: next.split(",") });
  };
  const kittlFirst = order === "kittl,kie";
  const perDay = kittlPerDay(balances, now);
  const low = kittlUnderReserve(choice, balances, now);
  const seen = balances?.seen_at
    ? `seen in the last run, ${timeAgo(Date.parse(balances.seen_at), now)}`
    : null;
  const kittl = balances?.kittl;
  return (
    <section className="cds-card" aria-labelledby="cds-providers">
      <div className="cds-card__head">
        <h3 className="cds-card__title" id="cds-providers">
          Image providers
        </h3>
      </div>
      <div className="cds-rows">
        <Row name="Order" hint="The next is tried when one runs out of credits." stack>
          <Seg label="Provider order" value={order} options={PROVIDER_ORDERS} onChange={pick} />
        </Row>
      </div>
      <div className="cds-balance">
        {order !== "kie" && (
          <div className="cds-balance__item" role="group" aria-label="Kittl">
            <div className="cds-balance__top">
              <span className="cds-provider__name">Kittl</span>
              <span className="cds-status">
                <ToneIcon tone={low ? "warn" : "ok"} size={14} />
                {low ? "Kie goes first today" : kittlRank(order)}
              </span>
            </div>
            <span className="cds-num">
              {kittl ? (
                <>
                  <strong>{kittl.remaining.toLocaleString("en-US")}</strong> credits left
                  {kittl.expires && `, renews ${renewal(kittl.expires)}`}
                  {perDay !== null && ` · ${Math.floor(perDay)} a day`}
                </>
              ) : (
                "Credits not seen yet: the next design run reads them from Kittl."
              )}
            </span>
            {kittl && seen && <span className="cds-row__hint">{`Kittl ${seen}.`}</span>}
            {kittlFirst && (
              <>
                {perDay !== null && <ReserveMeter perDay={perDay} reserve={reserve} />}
                <span className="cds-inline">
                  Keep
                  <UnitInput
                    label="Kittl credits kept a day"
                    text={reserveText}
                    onText={editReserve}
                    onBlur={commitReserve}
                    unit="a day"
                    invalid={reserveValue === null}
                  />
                  for using Kittl yourself. 0 turns it off.
                </span>
                {reserveValue === null && (
                  <span className="adm-error-text" role="alert">
                    {wholeProblem(0)}
                  </span>
                )}
              </>
            )}
          </div>
        )}
        {order !== "kittl" && (
          <div className="cds-balance__item" role="group" aria-label="Kie">
            <div className="cds-balance__top">
              <span className="cds-provider__name">Kie</span>
              <span className="cds-status">
                <ToneIcon tone={kieConnected(balances) ? "ok" : "bad"} size={14} />
                {kieConnected(balances) ? "Connected" : "No key"}
              </span>
            </div>
            <span className="cds-num">{kieLine(balances)}</span>
            {balances?.kie_credits != null && seen && (
              <span className="cds-row__hint">{`Kie ${seen}.`}</span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function kittlRank(order: ProviderOrder): string {
  return order === "kie,kittl" ? "Second" : "Goes first";
}

/** A key the app sees, or credits a run read with one. Unknown until the balances load. */
function kieConnected(balances: ProviderBalances | null): boolean {
  return balances === null || balances.kie_key_set || balances.kie_credits != null;
}

function kieLine(balances: ProviderBalances | null) {
  if (balances?.kie_credits != null)
    return (
      <>
        <strong>{balances.kie_credits.toLocaleString("en-US")}</strong> credits left
      </>
    );
  if (!kieConnected(balances)) return "Put KIE_API_KEY in the workspace .env.";
  return "Key in the workspace .env · credits not seen yet.";
}
