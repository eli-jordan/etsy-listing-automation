import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import {
  KIE_OK,
  type Kittl,
  MESSAGES,
  type MessageKind,
  POLICY,
  PRINT_FILES,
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
  type Tone,
  ToneIcon,
  UnitInput,
  plural,
  policySentence,
} from "./_parts";
import { T3Block } from "./_T3";

/** Direction 2, Health first: a strip saying whether custom orders can run, then the
 * settings in two columns, buyer-facing on the left and the machinery on the right. */
export function HealthFirst({
  t3,
  kittl,
  editing,
}: {
  t3: T3State;
  kittl: Kittl;
  editing?: MessageKind;
}) {
  return (
    <AdminChrome wide>
      <div className="cda-head">
        <div>
          <h2 className="cda-head__title">Custom designs</h2>
          <p className="cda-head__lede">How custom orders run. A change applies from the next proof.</p>
        </div>
      </div>
      <HealthStrip t3={t3} kittl={kittl} />
      <div className="cda-grid">
        <div>
          <Policy />
          <Messages />
        </div>
        <div>
          <Agent t3={t3} kittl={kittl} />
          <RunsCard />
          <PrintFilesCard />
        </div>
      </div>
      {editing && <MessageSheet kind={editing} />}
    </AdminChrome>
  );
}

function HealthItem({ name, tone, state, detail }: { name: string; tone: Tone; state: string; detail: string }) {
  return (
    <button type="button" className={`cda-health__item cda-health__item--${tone}`}>
      <ToneIcon tone={tone} size={20} />
      <span className="cda-health__name">{name}</span>
      <span className="cda-health__state">{state}</span>
      <span className="cda-health__detail">{detail}</span>
    </button>
  );
}

function HealthStrip({ t3, kittl }: { t3: T3State; kittl: Kittl }) {
  const low = belowReserve(kittl);
  const upscaler = UPSCALERS.find((u) => u.value === PRINT_FILES.upscaler)!;
  return (
    <div className="cda-health" role="group" aria-label="Setup health">
      {t3.kind === "ready" ? (
        <HealthItem name="T3 project" tone="ok" state="Ready" detail={t3.project.title} />
      ) : t3.kind === "gaps" ? (
        <HealthItem
          name="T3 project"
          tone="bad"
          state="Needs setup"
          detail={`${plural(t3.gaps.length, "thing")} missing; design runs can't start`}
        />
      ) : (
        <HealthItem name="T3 project" tone="bad" state="Not chosen" detail="Design runs can't start" />
      )}
      <HealthItem
        name="Kittl"
        tone={low ? "warn" : "ok"}
        state={`${kittl.creditsLeft} credits`}
        detail={
          low
            ? `${perDay(kittl)} a day until ${kittl.renewsOn}, under your ${kittl.reservePerDay}: Kie goes first`
            : `${perDay(kittl)} a day until ${kittl.renewsOn}`
        }
      />
      <HealthItem
        name="Kie"
        tone={KIE_OK.connected ? "ok" : "bad"}
        state={`${KIE_OK.credits?.toLocaleString("en-US")} credits`}
        detail="Key found in the workspace .env"
      />
      <HealthItem
        name="Print files"
        tone="ok"
        state={upscaler.label}
        detail={`Up to ${PRINT_FILES.semiTransparentPercent}% semi-transparent`}
      />
    </div>
  );
}

function Policy() {
  const p = POLICY;
  return (
    <section className="cda-card" aria-labelledby="v2-policy">
      <div className="cda-card__head">
        <h3 className="cda-card__title" id="v2-policy">
          What buyers get
        </h3>
      </div>
      <div className="cda-rows">
        <Row name="Reply within" hint="Stated in every proof.">
          <UnitInput label="Reply within, hours" value={String(p.replyWithinHours)} unit="hours" width={3} />
        </Row>
        <Row name="Print anyway after" hint="If the buyer stays quiet. Not shown to them.">
          <UnitInput label="Print anyway after, hours" value={String(p.printAnywayAfterHours)} unit="hours" width={3} />
        </Row>
        <Row name="Free revisions" hint="Plus one more made free before the price applies.">
          <UnitInput label="Free revisions" value={String(p.freeRevisions)} unit="revisions" width={2} />
        </Row>
        <Row name="Each revision after that" hint="In US dollars. Empty says “a small fee”.">
          <UnitInput label="Extra revision price, US dollars" value={p.extraRevisionPrice!.toFixed(2)} prefix="$" width={5} />
        </Row>
        <Row name="Processing time" hint="The Etsy profile custom listings use.">
          <span className="cda-readonly">
            {p.processing.minDays} to {p.processing.maxDays} business days
          </span>
        </Row>
      </div>
      <p className="cda-buyer-says">
        <strong>In short</strong>
        {policySentence(p)}
      </p>
    </section>
  );
}

function Messages() {
  return (
    <section className="cda-card" aria-labelledby="v2-messages">
      <div className="cda-card__head">
        <h3 className="cda-card__title" id="v2-messages">
          Buyer messages
        </h3>
        <span className="cda-card__aside">{MESSAGES.length} drafts, in the order buyers get them</span>
      </div>
      <ul className="cda-msgs">
        {MESSAGES.map((m) => (
          <li key={m.kind} className="cda-msg" style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
            <span className="cda-msg__title">
              <span>
                {m.title} {m.edited && <span className="cda-edited">Edited</span>}
                <span className="cda-msg__when">{m.when}</span>
              </span>
            </span>
            <button type="button" className="btn btn-ghost cda-reset" aria-label={`Open ${m.title}`}>
              <PencilSimpleIcon size={14} /> Open
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Agent({ t3, kittl }: { t3: T3State; kittl: Kittl }) {
  const low = belowReserve(kittl);
  const providers = low
    ? [
        { name: "Kie", fact: `${KIE_OK.credits?.toLocaleString("en-US")} credits`, note: "First today: Kittl is under your reserve" },
        { name: "Kittl", fact: `${kittl.creditsLeft} credits`, note: "Your first choice" },
      ]
    : [
        { name: "Kittl", fact: `${kittl.creditsLeft} credits`, note: "Fixed-price credits" },
        { name: "Kie", fact: `${KIE_OK.credits?.toLocaleString("en-US")} credits`, note: "When Kittl runs out" },
      ];
  return (
    <section className="cda-card" aria-labelledby="v2-agent">
      <div className="cda-card__head">
        <h3 className="cda-card__title" id="v2-agent">
          Design agent
        </h3>
      </div>
      <h4 className="cda-card__sub" style={{ marginTop: 8, marginBottom: 8 }}>
        T3 project
      </h4>
      <T3Block state={t3} />
      <h4 className="cda-card__sub">Image providers, in order</h4>
      <ol className="cda-providers">
        {providers.map((p, i) => (
          <li key={p.name} className="cda-provider">
            <DotsSixVerticalIcon size={18} className="cda-provider__grip" aria-label={`Drag ${p.name}`} />
            <span className="cda-provider__rank">{i + 1}</span>
            <span>
              <span className="cda-provider__name">{p.name}</span>{" "}
              <span className="cda-muted" style={{ fontSize: 13 }}>
                · {p.note}
              </span>
            </span>
            <span className="cda-num" style={{ fontSize: 13.5, fontWeight: 600 }}>
              {p.fact}
            </span>
          </li>
        ))}
      </ol>
      <div className="cda-rows" style={{ marginTop: 4 }}>
        <Row
          name="Keep Kittl credits for yourself"
          hint={
            <>
              <span style={{ display: "block", marginBottom: 6 }}>
                {perDay(kittl)} a day left until {kittl.renewsOn}. Under what you keep, Kie goes first.
              </span>
              <ReserveMeter kittl={kittl} />
            </>
          }
        >
          <UnitInput label="Kittl credits kept a day" value={String(kittl.reservePerDay)} unit="a day" width={3} />
        </Row>
      </div>
    </section>
  );
}

function RunsCard() {
  return (
    <section className="cda-card" aria-labelledby="v2-runs">
      <div className="cda-card__head">
        <h3 className="cda-card__title" id="v2-runs">
          Each design run
        </h3>
        <span className="cda-card__aside">The editor can change the budget per run</span>
      </div>
      <div className="cda-rows">
        <Row name="Runs at once">
          <UnitInput label="Runs at once" value={String(RUNS.atOnce)} unit="run" width={2} />
        </Row>
        <Row name="Stop a run after">
          <UnitInput label="Time limit, minutes" value={String(RUNS.timeLimitMinutes)} unit="minutes" width={3} />
        </Row>
        <Row name="Budget">
          <span className="cda-inline">
            <UnitInput label="Images per run" value={String(RUNS.generationsPerRun)} unit="images" width={2} />
            <UnitInput label="Spend per run, US dollars" value={RUNS.spendPerRun.toFixed(2)} prefix="$" width={4} />
          </span>
        </Row>
      </div>
    </section>
  );
}

function PrintFilesCard() {
  const upscaler = UPSCALERS.find((u) => u.value === PRINT_FILES.upscaler)!;
  return (
    <section className="cda-card" aria-labelledby="v2-print">
      <div className="cda-card__head">
        <h3 className="cda-card__title" id="v2-print">
          Print files
        </h3>
      </div>
      <div className="cda-rows">
        <Row name="Upscaler" hint={upscaler.hint}>
          <Seg
            label="Upscaler"
            value={PRINT_FILES.upscaler}
            options={UPSCALERS.map((u) => ({ value: u.value, label: u.value === "realesrgan-x4plus" ? "x4plus" : "x4plus anime" }))}
          />
        </Row>
        <Row name="Semi-transparent pixels" hint="Engraving styles read 1.2 to 1.8%.">
          <UnitInput label="Semi-transparent share, percent" value={String(PRINT_FILES.semiTransparentPercent)} prefix="up to" unit="%" width={3} />
        </Row>
      </div>
    </section>
  );
}

/** One message over the page: the text and its preview side by side, Previous and Next. */
function MessageSheet({ kind }: { kind: MessageKind }) {
  const m = message(kind);
  const index = MESSAGES.indexOf(m);
  const prev = MESSAGES[index - 1];
  const next = MESSAGES[index + 1];
  return (
    <>
      <div className="cda-scrim" />
      <aside className="cda-sheet" role="dialog" aria-modal="true" aria-labelledby="v2-sheet-title">
        <div className="cda-sheet__head">
          <div>
            <h3 className="cda-sheet__title" id="v2-sheet-title">
              {m.title} {m.edited && <span className="cda-edited">Edited</span>}
            </h3>
            <span className="cda-muted" style={{ fontSize: 13.5 }}>
              Drafted when: {m.when.charAt(0).toLowerCase() + m.when.slice(1)}. Message {index + 1} of {MESSAGES.length}.
            </span>
          </div>
          <button type="button" className="cda-icon-btn" aria-label="Close">
            <XIcon size={20} />
          </button>
        </div>
        <div className="cda-sheet__body">
          <MessageEditor message={m} rows={16} />
          <MessagePreview message={m} />
        </div>
        <div className="cda-sheet__foot">
          <button type="button" className="btn btn-secondary" disabled={!prev}>
            <CaretLeftIcon size={14} /> {prev?.title ?? "Previous"}
          </button>
          <button type="button" className="btn btn-secondary" disabled={!next}>
            {next?.title ?? "Next"} <CaretRightIcon size={14} />
          </button>
        </div>
      </aside>
    </>
  );
}
