import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { FolderSimpleIcon } from "@phosphor-icons/react/dist/csr/FolderSimple";
import { useRef, useState } from "react";
import type { ProviderBalances } from "../../api/providerBalances";
import type { T3ProjectStatus } from "../../api/t3Project";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { timeAgo } from "../../components/ui/timeAgo";
import {
  Card,
  Columns,
  HINT,
  ReserveMeter,
  Row,
  STATUS,
  STRONG,
  Seg,
  ToneIcon,
  UnitInput,
} from "./customDesignsParts";

const BALANCE = "grid gap-2 rounded-sm bg-bg p-3";
const NUMBER = "text-[14px] tabular-nums";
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
    <Columns>
      <div>
        <Card title="T3 project" aside="Where design runs start">
          <T3Card state={t3} onSetUp={onSetUp} />
        </Card>
        <RunLimits settings={settings} onSave={onSave} />
      </div>
      <Providers
        choice={choice}
        onChoice={onChoice}
        balances={balances}
        now={now}
        onSave={onSave}
      />
    </Columns>
  );
}

/** The workspace's T3 project: ready, or what it lacks with Set up for what the app can do. */
function T3Card({ state, onSetUp }: { state: T3State; onSetUp: () => void }) {
  if (state.kind === "checking") return <p className={HINT}>Checking…</p>;
  if (state.kind === "failed")
    return (
      <p className="text-[12.5px] text-danger" role="alert">
        {state.message}
      </p>
    );
  const { status, busy } = state;
  const fixable = status.gaps.some((gap) => gap.fixable);
  return (
    <div className="my-2 grid grid-cols-[minmax(0,1fr)] gap-2">
      <div className="flex items-center gap-3 rounded-sm border border-divider bg-bg px-3 py-2">
        <FolderSimpleIcon size={20} />
        <div className="min-w-0 flex-1">
          <span className={`block truncate ${STRONG}`}>{status.project ?? status.title}</span>
          <span className="block truncate text-[12.5px] text-ink-58">{status.root}</span>
        </div>
        <span className={STATUS} role="status">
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
        <span className={HINT}>
          Design runs find the skill, the repo, etsy-listings, t3 and this app.
        </span>
      ) : (
        <div className="flex items-end justify-between gap-4 phone:flex-col phone:items-stretch">
          <ul className="m-0 grid list-none gap-[4px] p-0 text-[13.5px]" aria-label="Still needed">
            {status.gaps.map((gap) => (
              <li className="flex items-center gap-[8px]" key={`${gap.key}:${gap.message}`}>
                <ToneIcon tone={gap.fixable ? "warn" : "bad"} size={14} />
                {gap.message}
              </li>
            ))}
          </ul>
          {fixable && (
            <button
              type="button"
              className="btn btn-primary flex-none whitespace-nowrap"
              disabled={busy}
              onClick={onSetUp}
            >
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
    <Card title="Each design run">
      <div>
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
    </Card>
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
    <Card title="Image providers">
      <div>
        <Row name="Order" hint="The next is tried when one runs out of credits." stack>
          <Seg label="Provider order" value={order} options={PROVIDER_ORDERS} onChange={pick} />
        </Row>
      </div>
      <div className="mt-2 grid gap-2">
        {order !== "kie" && (
          <div className={BALANCE} role="group" aria-label="Kittl">
            <div className="flex items-center justify-between">
              <span className={STRONG}>Kittl</span>
              <span className={STATUS}>
                <ToneIcon tone={low ? "warn" : "ok"} size={14} />
                {low ? "Kie goes first today" : kittlRank(order)}
              </span>
            </div>
            <span className={NUMBER}>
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
            {kittl && seen && <span className={HINT}>{`Kittl ${seen}.`}</span>}
            {kittlFirst && (
              <>
                {perDay !== null && <ReserveMeter perDay={perDay} reserve={reserve} />}
                <span className="inline-flex flex-wrap items-center gap-2 text-[14px]">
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
                  <span className="text-[12.5px] text-danger" role="alert">
                    {wholeProblem(0)}
                  </span>
                )}
              </>
            )}
          </div>
        )}
        {order !== "kittl" && (
          <div className={BALANCE} role="group" aria-label="Kie">
            <div className="flex items-center justify-between">
              <span className={STRONG}>Kie</span>
              <span className={STATUS}>
                <ToneIcon tone={kieConnected(balances) ? "ok" : "bad"} size={14} />
                {kieConnected(balances) ? "Connected" : "No key"}
              </span>
            </div>
            <span className={NUMBER}>{kieLine(balances)}</span>
            {balances?.kie_credits != null && seen && (
              <span className={HINT}>{`Kie ${seen}.`}</span>
            )}
          </div>
        )}
      </div>
    </Card>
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
