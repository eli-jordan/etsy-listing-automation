import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import {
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
  perDay,
} from "./_fixtures";
import {
  AdminChrome,
  FilledText,
  MessageEditor,
  MessagePreview,
  ReserveMeter,
  Row,
  Seg,
  ToneIcon,
  UnitInput,
  gist,
  kittlLine,
  policySentence,
  usd,
  useScrolledTo,
} from "./_parts";
import { T3Block } from "./_T3";

/** Direction 1, Everyday first: the order policy on top, then one folded line for the
 * design agent and print files, then the buyer messages. */
export function EverydayFirst({
  t3,
  kittl,
  advanced = false,
  editing,
  scrollTo,
}: {
  t3: T3State;
  kittl: Kittl;
  advanced?: boolean;
  editing?: MessageKind;
  scrollTo?: string;
}) {
  useScrolledTo(scrollTo ?? "");
  const blocked = t3.kind !== "ready";
  return (
    <AdminChrome>
      <div className="cda-head">
        <div>
          <h2 className="cda-head__title">Custom designs</h2>
          <p className="cda-head__lede">How custom orders run. A change applies from the next proof.</p>
        </div>
      </div>
      {blocked && !advanced && (
        <div className="cda-notice cda-notice--bad" role="alert">
          <ToneIcon tone="bad" size={18} />
          <span>
            Design runs can't start: the T3 project {t3.kind === "none" ? "isn't chosen" : "needs setting up"}.
          </span>
          <button type="button" className="btn btn-secondary">
            Fix it
          </button>
        </div>
      )}
      <Orders />
      <Advanced t3={t3} kittl={kittl} open={advanced} />
      <section className="cda-card" aria-labelledby="v1-messages" id="v1-messages-card">
        <div className="cda-card__head">
          <h3 className="cda-card__title" id="v1-messages">
            Buyer messages
          </h3>
          <span className="cda-card__aside">Shown with a sample order. You can still change each one in Etsy.</span>
        </div>
        <ul className="cda-msgs">
          {MESSAGES.map((m) =>
            m.kind === editing ? (
              <li key={m.kind} className="cda-msg cda-msg--open" style={{ display: "block", cursor: "default" }}>
                <div className="cda-card__head">
                  <span className="cda-msg__title">
                    {m.title}
                    {m.edited && <span className="cda-edited">Edited</span>}
                    <span className="cda-msg__when">· {m.when}</span>
                  </span>
                  <button type="button" className="btn btn-secondary">
                    Done
                  </button>
                </div>
                <div className="cda-msg-editor">
                  <MessageEditor message={m} />
                  <MessagePreview message={m} />
                </div>
              </li>
            ) : (
              <li key={m.kind} className="cda-msg">
                <span className="cda-msg__title">
                  <span>
                    {m.title} {m.edited && <span className="cda-edited">Edited</span>}
                    <span className="cda-msg__when">{m.when}</span>
                  </span>
                </span>
                <span className="cda-msg__gist">
                  <FilledText body={gist(m.body)} />
                </span>
                <button type="button" className="btn btn-ghost cda-reset" aria-label={`Edit ${m.title}`}>
                  <PencilSimpleIcon size={14} /> Edit
                </button>
              </li>
            ),
          )}
        </ul>
      </section>
    </AdminChrome>
  );
}

function Orders() {
  const p = POLICY;
  return (
    <section className="cda-card" aria-labelledby="v1-orders">
      <div className="cda-card__head">
        <h3 className="cda-card__title" id="v1-orders">
          Orders
        </h3>
      </div>
      <div className="cda-rows">
        <Row name="Buyers reply within" hint="Stated in every proof. The reminder is drafted after it.">
          <UnitInput label="Buyers reply within, hours" value={String(p.replyWithinHours)} unit="hours" width={3} />
        </Row>
        <Row name="Print anyway after" hint="The latest proof prints if the buyer stays quiet. Never shown to them.">
          <UnitInput label="Print anyway after, hours" value={String(p.printAnywayAfterHours)} unit="hours" width={3} />
        </Row>
        <Row name="Free revisions" hint="One more change is still made free; after that the buyer pays.">
          <UnitInput label="Free revisions" value={String(p.freeRevisions)} unit="revisions" width={2} />
        </Row>
        <Row name="Extra revision price" hint="Quoted in US dollars. Left empty, messages say “a small fee”.">
          <UnitInput label="Extra revision price, US dollars" value={p.extraRevisionPrice!.toFixed(2)} prefix="$" width={5} />
        </Row>
        <Row name="Processing time" hint="Every custom listing uses this Etsy processing profile.">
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

function Advanced({ t3, kittl, open }: { t3: T3State; kittl: Kittl; open: boolean }) {
  const t3Tone = t3.kind === "ready" ? "ok" : "bad";
  const kittlTone = belowReserve(kittl) ? "warn" : "ok";
  const upscaler = UPSCALERS.find((u) => u.value === PRINT_FILES.upscaler)!;
  return (
    <section className="cda-disclosure" data-open={open} id="v1-advanced">
      <button type="button" className="cda-disclosure__summary" aria-expanded={open}>
        <span className="cda-disclosure__title">Design agent and print files</span>
        <span className="cda-disclosure__facts">
          <span>
            <ToneIcon tone={t3Tone} size={14} />
            {t3.kind === "ready" ? "T3 ready" : t3.kind === "none" ? "No T3 project" : "T3 needs setup"}
          </span>
          <span>
            <ToneIcon tone={kittlTone} size={14} />
            Kittl {perDay(kittl)} credits a day
          </span>
          <span>{usd(RUNS.spendPerRun)} per run</span>
          <span>{upscaler.label}</span>
        </span>
        <CaretDownIcon size={18} className="cda-disclosure__caret" />
      </button>
      {open && (
        <div className="cda-disclosure__body">
          <h4 className="cda-card__sub">Where design runs start</h4>
          <div style={{ marginTop: 8 }}>
            <T3Block state={t3} />
          </div>
          <h4 className="cda-card__sub">Image providers</h4>
          <div className="cda-rows">
            <Row name="Order" hint="The next one is tried when one runs out of credits.">
              <Seg label="Provider order" value="kittl,kie" options={PROVIDER_ORDERS} />
            </Row>
            <Row
              name="Keep Kittl credits for yourself"
              hint={
                <>
                  <span style={belowReserve(kittl) ? { color: "var(--color-warning-ink)", fontWeight: 600 } : undefined}>
                    {kittl.creditsLeft} left: {kittlLine(kittl)}.
                  </span>
                  <span style={{ display: "block", maxWidth: 360, marginTop: 6 }}>
                    <ReserveMeter kittl={kittl} />
                  </span>
                </>
              }
            >
              <UnitInput label="Kittl credits kept a day" value={String(kittl.reservePerDay)} unit="a day" width={3} />
            </Row>
          </div>
          <h4 className="cda-card__sub">Each design run</h4>
          <div className="cda-rows">
            <Row name="Runs at once" hint="Raise it once parallel T3 runs are proven.">
              <UnitInput label="Runs at once" value={String(RUNS.atOnce)} unit={RUNS.atOnce === 1 ? "run" : "runs"} width={2} />
            </Row>
            <Row name="Time limit" hint="A run still going after this is stopped.">
              <UnitInput label="Time limit, minutes" value={String(RUNS.timeLimitMinutes)} unit="minutes" width={3} />
            </Row>
            <Row name="Budget" hint="The default; the design editor can change it for one run.">
              <span className="cda-inline">
                <UnitInput label="Generations per run" value={String(RUNS.generationsPerRun)} unit="images" width={2} />
                <span className="cda-muted">and</span>
                <UnitInput label="Spend per run, US dollars" value={RUNS.spendPerRun.toFixed(2)} prefix="$" width={4} />
              </span>
            </Row>
          </div>
          <h4 className="cda-card__sub">Print files</h4>
          <div className="cda-rows">
            <Row name="Upscaler" hint={upscaler.hint}>
              <Seg
                label="Upscaler"
                value={PRINT_FILES.upscaler}
                options={UPSCALERS.map((u) => ({ value: u.value, label: u.value === "realesrgan-x4plus" ? "x4plus" : "x4plus anime" }))}
              />
            </Row>
            <Row name="Semi-transparent pixels" hint="The most a print file may have. Engraving styles read 1.2 to 1.8%.">
              <UnitInput label="Semi-transparent share, percent" value={String(PRINT_FILES.semiTransparentPercent)} unit="%" width={3} />
            </Row>
          </div>
        </div>
      )}
    </section>
  );
}
