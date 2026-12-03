import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  type BuyerMessages as Messages,
  type BuyerMessageTemplate,
  getBuyerMessages,
  saveBuyerMessage,
} from "../../api/buyerMessages";
import { getT3ProjectStatus, setUpT3Project, type T3ProjectStatus } from "../../api/t3Project";
import type { WorkspaceSettings } from "../../api/workspaceSettings";

// The Admin page's Custom designs panel (technical design, *Shop-wide settings* and *Buyer
// message templates*). Processing time and the provider order left the listing for here
// (interactions, *Open questions*). Each field saves on leaving it, only what changed.

type CustomDesigns = WorkspaceSettings["custom_designs"];
type Changes = Record<string, unknown>;
type Check = (value: number) => string | null;

const PROVIDER_ORDERS = [
  ["kittl,kie", "Kittl, then Kie when Kittl is out of credits"],
  ["kie,kittl", "Kie, then Kittl when Kie is out of credits"],
  ["kie", "Kie only"],
  ["kittl", "Kittl only"],
] as const;

const UPSCALERS = [
  ["realesrgan-x4plus", "Real-ESRGAN x4plus: keeps engraving hatching and stipple"],
  ["realesrgan-x4plus-anime", "Real-ESRGAN x4plus anime: smoother, merges fine lines"],
] as const;

const whole =
  (min: number): Check =>
  (value) =>
    Number.isInteger(value) && value >= min ? null : `A whole number, ${min} or more.`;

export function CustomDesignsSettings({
  settings,
  processing,
  fieldErrors,
  onSave,
}: {
  settings: CustomDesigns;
  processing: WorkspaceSettings["custom_processing"];
  fieldErrors: Record<string, string>;
  onSave: (changes: Changes) => void;
}) {
  const runs = settings.design_runs;
  const [reply, setReply] = useState(settings.reply_within_hours);
  const [printAnyway, setPrintAnyway] = useState(settings.print_anyway_after_hours);
  const errors = Object.entries(fieldErrors).filter(([key]) => key.startsWith("custom_designs"));
  return (
    <section className="b-panel" aria-labelledby="settings-custom-designs">
      <div className="b-panel__head">
        <div>
          <h2 className="b-panel__title" id="settings-custom-designs">
            Custom designs
          </h2>
          <p className="b-panel__lede">
            How custom orders run. A change applies from the next proof, design run or print file.
          </p>
        </div>
      </div>
      <h3 className="sa-subhead">Replies and revisions</h3>
      <div className="sa-fields">
        <NumberField
          label="Reply within (hours)"
          hint="Stated to the buyer in each proof. The reminder is drafted after it."
          saved={settings.reply_within_hours}
          check={(value) =>
            whole(1)(value) ??
            (value > printAnyway ? `At most the print-anyway time (${printAnyway} hours).` : null)
          }
          onCommit={(value) => {
            setReply(value);
            onSave({ reply_within_hours: value });
          }}
        />
        <NumberField
          label="Print anyway after (hours)"
          hint="The latest proof counts as approved after it. Never shown to the buyer."
          saved={settings.print_anyway_after_hours}
          check={(value) =>
            whole(1)(value) ??
            (value < reply
              ? `At least the reply time (${reply} hours), so a design never prints before the buyer could reply.`
              : null)
          }
          onCommit={(value) => {
            setPrintAnyway(value);
            onSave({ print_anyway_after_hours: value });
          }}
        />
        <NumberField
          label="Free revisions"
          hint="Revised proofs included. The first change request after them is still made, at no additional cost; later ones wait for you."
          saved={settings.free_revisions}
          check={whole(0)}
          onCommit={(value) => onSave({ free_revisions: value })}
        />
        <PriceField
          label="Extra revision price (USD, quoted to the buyer)"
          hint="What another revision costs after that, paid through an Etsy custom order. Leave it empty and the message says “a small fee”."
          saved={
            settings.extra_revision_price == null ? null : Number(settings.extra_revision_price)
          }
          onCommit={(value) => onSave({ extra_revision_price: value })}
        />
      </div>
      <h3 className="sa-subhead">Processing time</h3>
      <p className="sp-limit-hint">
        {processing.min_days} to {processing.max_days} business days, made to order. Every custom
        listing deploys with this Etsy processing profile
        {settings.processing_profile_id != null ? ` (${settings.processing_profile_id})` : ""},
        which the app creates once.
      </p>
      <h3 className="sa-subhead">Design agent</h3>
      <div className="sa-fields">
        <SelectField
          label="Provider order"
          saved={(settings.providers ?? ["kittl", "kie"]).join(",")}
          options={PROVIDER_ORDERS}
          onCommit={(value) => onSave({ providers: value.split(",") })}
        />
        <NumberField
          label="Keep for using Kittl yourself (credits per day)"
          hint="When Kittl comes before Kie, Kie goes first while Kittl's monthly credits left, shared over the days until they renew, are fewer than this. 0 turns it off."
          saved={settings.kittl_reserve_per_day ?? 10}
          check={whole(0)}
          onCommit={(value) => onSave({ kittl_reserve_per_day: value })}
        />
        <TextField
          label="T3 project"
          hint="The T3 Code project rooted at this workspace, where design runs start."
          saved={runs?.t3_project ?? null}
          onCommit={(value) => onSave({ design_runs: { t3_project: value } })}
        />
        <T3ProjectSetup />
        <NumberField
          label="Design runs at once"
          hint="Ships at 10, the technical design's default. Set it to 1 until parallel T3 runs are shown to work (launch checklist)."
          saved={runs?.max_concurrent ?? 10}
          check={whole(1)}
          onCommit={(value) => onSave({ design_runs: { max_concurrent: value } })}
        />
        <NumberField
          label="Run time limit (minutes)"
          saved={runs?.timeout_minutes ?? 20}
          check={whole(1)}
          onCommit={(value) => onSave({ design_runs: { timeout_minutes: value } })}
        />
        <NumberField
          label="Generations per run"
          hint="The default budget; the design editor can set another for one run."
          saved={settings.budget?.max_generations ?? 8}
          check={whole(1)}
          onCommit={(value) => onSave({ budget: { max_generations: value } })}
        />
        <NumberField
          label="Spend per run ($)"
          saved={Number(settings.budget?.max_spend ?? "0.60")}
          step={0.01}
          check={(value) => (value >= 0 ? null : "An amount of 0 or more.")}
          onCommit={(value) => onSave({ budget: { max_spend: Math.round(value * 100) / 100 } })}
        />
      </div>
      <h3 className="sa-subhead">Print files</h3>
      <div className="sa-fields">
        <SelectField
          label="Upscaler model"
          saved={settings.upscaler?.model ?? "realesrgan-x4plus"}
          options={UPSCALERS}
          onCommit={(value) => onSave({ upscaler: { model: value } })}
        />
        <NumberField
          label="Semi-transparent share (%)"
          hint="How much of a print file may be neither clear nor opaque. Engraving styles read 1.2 to 1.8%."
          saved={Math.round((settings.print_files?.semi_transparent_limit ?? 0.025) * 10000) / 100}
          step={0.1}
          check={(value) => (value > 0 && value <= 100 ? null : "More than 0 and at most 100.")}
          onCommit={(value) =>
            onSave({ print_files: { semi_transparent_limit: Math.round(value * 100) / 10000 } })
          }
        />
      </div>
      {errors.map(([key, message]) => (
        <p className="adm-error-text" role="alert" key={key}>
          {message}
        </p>
      ))}
    </section>
  );
}

/** Whether the workspace's T3 project lets design runs find the skill, the repo, the
 * commands and this app, with Set up for what the app can write itself. */
function T3ProjectSetup() {
  const [status, setStatus] = useState<T3ProjectStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = useCallback((work: Promise<T3ProjectStatus>) => {
    return work
      .then(
        (read) => {
          setStatus(read);
          setError(null);
        },
        (failed: unknown) =>
          setError(failed instanceof Error ? failed.message : "Could not check the T3 project"),
      )
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    void shown(getT3ProjectStatus());
  }, [shown]);
  const setUp = () => {
    setBusy(true);
    void shown(setUpT3Project());
  };
  const fixable = status?.gaps.some((gap) => gap.fixable) ?? false;
  return (
    <div className="sa-field" role="group" aria-label="T3 project setup">
      <span className="sd-label sd-label__name">T3 project setup</span>
      {status === null && error === null && <p className="sp-limit-hint">Checking…</p>}
      {status?.ready && (
        <p className="sp-limit-hint" role="status">
          Ready. Design runs find the skill, the repo, etsy-listings, t3 and this app.
        </p>
      )}
      {status && !status.ready && (
        <>
          <p className="sp-limit-hint">Design runs in {status.root} still need:</p>
          <ul className="sa-gaps">
            {status.gaps.map((gap) => (
              <li key={`${gap.key}:${gap.message}`} className="sp-limit-hint">
                {gap.message}
              </li>
            ))}
          </ul>
          {fixable && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={setUp}>
              Set up
            </button>
          )}
        </>
      )}
      {error && (
        <p className="adm-error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

type Read<T> = (text: string) => { value: T } | { problem: string };

function NumberField({
  saved,
  step = 1,
  check,
  ...field
}: {
  label: string;
  hint?: string;
  saved: number;
  step?: number;
  check: Check;
  onCommit: (value: number) => void;
}) {
  const read: Read<number> = (text) => {
    const value = text.trim() === "" ? Number.NaN : Number(text);
    const problem = check(value);
    return problem === null ? { value } : { problem };
  };
  return <BlurField {...field} saved={saved} text={String(saved)} read={read} step={step} />;
}

const AMOUNT = /^\d+(\.\d{1,2})?$/;

/** An amount in US dollars, or empty for none. */
function PriceField({
  saved,
  ...field
}: {
  label: string;
  hint: string;
  saved: number | null;
  onCommit: (value: number | null) => void;
}) {
  const read: Read<number | null> = (text) => {
    const amount = text.trim();
    if (amount === "") return { value: null };
    const value = Number(amount);
    return AMOUNT.test(amount) && value > 0
      ? { value }
      : { problem: "An amount more than 0, with at most two decimals." };
  };
  return (
    <BlurField
      {...field}
      saved={saved}
      text={saved == null ? "" : String(saved)}
      read={read}
      step={0.01}
    />
  );
}

function TextField({
  saved,
  ...field
}: {
  label: string;
  hint: string;
  saved: string | null;
  onCommit: (value: string | null) => void;
}) {
  const read: Read<string | null> = (text) => ({ value: text.trim() || null });
  return <BlurField {...field} saved={saved} text={saved ?? ""} read={read} />;
}

/** An input that saves on leaving it when `read` accepts a changed value. */
function BlurField<T>({
  label,
  hint,
  saved,
  text: initial,
  read,
  step,
  onCommit,
}: {
  label: string;
  hint?: string;
  saved: T;
  text: string;
  read: Read<T>;
  step?: number;
  onCommit: (value: T) => void;
}) {
  const id = useId();
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const committed = useRef(saved);
  const commit = () => {
    const outcome = read(text);
    setError("problem" in outcome ? outcome.problem : null);
    if ("problem" in outcome || outcome.value === committed.current) return;
    committed.current = outcome.value;
    onCommit(outcome.value);
  };
  return (
    <div className="sa-field">
      <label className="sd-label sd-label__name" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        {...(step !== undefined && { type: "number", step })}
        value={text}
        aria-invalid={error !== null ? true : undefined}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
      />
      {hint && <p className="sp-limit-hint">{hint}</p>}
      {error && (
        <p className="adm-error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SelectField({
  label,
  saved,
  options,
  onCommit,
}: {
  label: string;
  saved: string;
  options: readonly (readonly [string, string])[];
  onCommit: (value: string) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(saved);
  return (
    <div className="sa-field">
      <label className="sd-label sd-label__name" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="adm-select"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          onCommit(event.target.value);
        }}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Each buyer message's text, saved to its `common-copy/` file with its front matter kept. */
export function BuyerMessages() {
  const [messages, setMessages] = useState<Messages | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const load = useCallback(() => {
    getBuyerMessages().then(
      (read) => {
        setMessages(read);
        setLoadError(null);
        setLoads((count) => count + 1);
      },
      (error: unknown) =>
        setLoadError(error instanceof Error ? error.message : "Could not read the messages"),
    );
  }, []);
  useEffect(load, [load]);
  return (
    <section className="b-panel" aria-labelledby="settings-buyer-messages">
      <div className="b-panel__head">
        <div>
          <h2 className="b-panel__title" id="settings-buyer-messages">
            Buyer messages
          </h2>
          <p className="b-panel__lede">
            The text the app drafts for each message. You can still change it in Etsy before
            sending. A line whose placeholder is empty is left out.
          </p>
        </div>
      </div>
      {loadError && (
        <p className="adm-error-text" role="alert">
          {loadError}
        </p>
      )}
      {messages && (
        <>
          <p className="sp-limit-hint">Placeholders: {messages.placeholders.join(", ")}</p>
          {messages.templates.map((template) => (
            <TemplateEditor key={`${template.kind}-${loads}`} template={template} onReload={load} />
          ))}
        </>
      )}
    </section>
  );
}

type TemplateState =
  { kind: "idle" | "saving" | "saved" | "stale" } | { kind: "refused"; message: string };

function TemplateEditor({
  template,
  onReload,
}: {
  template: BuyerMessageTemplate;
  onReload: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(template.body ?? "");
  const [state, setState] = useState<TemplateState>({ kind: "idle" });
  const saved = useRef({ body: template.body ?? "", revision: template.revision });
  const commit = async () => {
    if (text === saved.current.body || state.kind === "stale") return;
    setState({ kind: "saving" });
    try {
      const outcome = await saveBuyerMessage(template.kind, saved.current.revision, text);
      if (outcome.kind === "saved") {
        saved.current = {
          body: outcome.template.body ?? text,
          revision: outcome.template.revision,
        };
        setState({ kind: "saved" });
      } else if (outcome.kind === "stale") {
        setState({ kind: "stale" });
      } else {
        const message = Object.values(outcome.fieldErrors)[0] ?? outcome.message;
        setState({ kind: "refused", message });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save the message";
      setState({ kind: "refused", message });
    }
  };
  return (
    <div className="sp-message">
      <label className="sd-label sd-label__name" htmlFor={id}>
        {template.title ?? template.kind}
      </label>
      <p className="sp-limit-hint s-mono">{template.ref}</p>
      {template.problem ? (
        <p className="adm-error-text" role="alert">
          {template.problem}
        </p>
      ) : (
        <textarea
          id={id}
          className="input sp-message__text"
          rows={8}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onBlur={() => void commit()}
        />
      )}
      {template.summary && <p className="sp-limit-hint">{template.summary}</p>}
      {state.kind === "saving" && <span role="status">Saving…</span>}
      {state.kind === "saved" && <span role="status">Saved</span>}
      {state.kind === "refused" && (
        <p className="adm-error-text" role="alert">
          {state.message}
        </p>
      )}
      {state.kind === "stale" && (
        <div className="adm-warn settings-notice" role="alert">
          <WarningIcon size={18} />
          <span>The file changed on disk. Nothing was overwritten.</span>
          <button type="button" className="btn btn-secondary" onClick={onReload}>
            Reload messages
          </button>
        </div>
      )}
    </div>
  );
}
