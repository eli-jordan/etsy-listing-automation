import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningOctagonIcon } from "@phosphor-icons/react/dist/csr/WarningOctagon";
import { type ReactNode, useRef, useState } from "react";
import type { SaveOutcome, ShopChanges, ShopField, ShopSettings } from "../../api/shop";
import { Info, type InfoState } from "./Info";
import {
  CREATE_LINKS,
  type Creatable,
  describeTerms,
  IS_SUPPLY,
  isPrintOnDemand,
  labelOf,
  type Option,
  policyKey,
  policyTerms,
  PRINT_ON_DEMAND,
  RENEWAL,
  WHEN_MADE,
  WHO_MADE,
} from "./shopFields";
import type { useShopLookups } from "./useShopLookups";
import type { FieldErrors } from "./useShopSettings";
import type { RefusedValue } from "./useSaveQueue";
import { DISCOVERY, Panel, SELECT } from "./Panel";

type Lookups = ReturnType<typeof useShopLookups>;
type Save = (changes: ShopChanges) => Promise<SaveOutcome | null>;
type Answer = "saved" | "unchanged" | "refused" | "unconfirmed";
type CommitOptions = { unchanged?: boolean };
type Commit = (changes: ShopChanges, options?: CommitOptions) => Promise<Answer>;
type Refusal = (value: string) => number | null;

const LABEL_NAME = "inline-flex items-center gap-[2px] text-[13px] font-semibold";
const TIER =
  "flex cursor-pointer items-center gap-[8px] rounded-sm border px-[14px] py-[8px] font-[inherit] text-[14px] leading-[inherit] font-semibold";

export function ListingDefaults({
  shop: saved,
  pending,
  save,
  discard,
  refusal,
  fieldErrors,
  locked,
  lookups,
  info,
}: {
  shop: ShopSettings;
  pending: ShopChanges;
  save: Save;
  discard: (changes: ShopChanges) => void;
  refusal: <K extends ShopField>(field: K) => RefusedValue<ShopChanges[K]> | null;
  fieldErrors: FieldErrors;
  locked: boolean;
  lookups: Lookups;
  info: InfoState;
}) {
  const shop = held(saved, pending);
  const defaults = shop.listing_defaults;
  const [customChosen, setCustomChosen] = useState(false);
  const tier = customChosen || !isPrintOnDemand(defaults) ? "custom" : "pod";
  const commit: Commit = (changes, { unchanged = false } = {}) => {
    if (unchanged) {
      discard(changes);
      return Promise.resolve("unchanged");
    }
    return save(changes).then(answerFor, (): Answer => "unconfirmed");
  };

  const choosePod = () => {
    setCustomChosen(false);
    void commit(PRINT_ON_DEMAND, { unchanged: isPrintOnDemand(defaults) });
  };
  const customCommit: Commit = (changes, options) => {
    setCustomChosen(true);
    return commit(changes, options);
  };

  function refusalFor<K extends ShopField>(
    field: K,
    display: (value: ShopChanges[K]) => string = (value) => String(value ?? ""),
  ): Refusal {
    return (value) => {
      const held = refusal(field);
      return held && display(held.value) === value ? held.attempt : null;
    };
  }

  return (
    <Panel
      id="sp-defaults"
      title="Listing defaults"
      lede="What every listing is set up with on Etsy, unless its own file says otherwise."
    >
      <span className={LABEL_NAME}>
        How your items are made <Info field="tier" info={info} />
      </span>
      <div className="mt-2 mb-3 flex gap-2" role="radiogroup" aria-label="How your items are made">
        {(
          [
            ["pod", "Print on demand", choosePod],
            ["custom", "Custom", () => setCustomChosen(true)],
          ] as const
        ).map(([id, label, choose]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={tier === id}
            disabled={locked}
            className={`${TIER} ${tier === id ? "border-accent-500 text-accent-800 [background:var(--color-accent-100)]" : "border-divider text-inherit [background:var(--color-bg)]"}`}
            onClick={() => tier !== id && choose()}
          >
            <span
              className={`inline-grid h-[14px] w-[14px] flex-none place-items-center rounded-[50%] [border:1.5px_solid_currentColor] ${tier === id ? "after:h-[6px] after:w-[6px] after:rounded-[50%] after:bg-current" : ""}`}
            />
            {label}
            {id === "pod" && (
              <span className="rounded-pill bg-accent-2 px-[6px] py-[1px] text-[10.5px] font-bold tracking-[0.04em] text-bg uppercase">
                Recommended
              </span>
            )}
          </button>
        ))}
      </div>

      {tier === "pod" ? (
        <dl
          className="m-0 rounded-sm border border-divider bg-bg"
          aria-label="What Print on demand sets"
        >
          {(
            [
              ["who_made", "Who made it", labelOf(WHO_MADE, defaults.who_made)],
              ["when_made", "When it was made", labelOf(WHEN_MADE, defaults.when_made)],
              ["is_supply", "What it is", labelOf(IS_SUPPLY, String(defaults.is_supply))],
            ] as const
          ).map(([field, label, value]) => (
            <div
              key={field}
              className="grid grid-cols-[220px_minmax(0,1fr)] items-center px-4 py-[6px] not-first:border-t not-first:border-t-divider phone:grid-cols-[minmax(0,1fr)]"
            >
              <dt>
                <span className="inline-flex items-center gap-[2px] text-[13px] font-medium text-ink-70">
                  {label} <Info field={field} info={info} />
                </span>
              </dt>
              <dd className="m-0 text-[14px] font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="grid grid-cols-3 gap-x-6 gap-y-3 rounded-sm border border-divider bg-bg px-4 pt-3 pb-4 phone:grid-cols-[minmax(0,1fr)]">
          <Field label="Who made it" field="who_made" info={info} error={fieldErrors.who_made}>
            <BlurSelect
              label="Who made it"
              saved={defaults.who_made}
              pending={"who_made" in pending}
              refusal={refusalFor("who_made")}
              options={withSaved(WHO_MADE, defaults.who_made)}
              disabled={locked}
              onCommit={(value, options) => customCommit({ who_made: value }, options)}
            />
          </Field>
          <Field
            label="When it was made"
            field="when_made"
            info={info}
            error={fieldErrors.when_made}
          >
            <BlurSelect
              label="When it was made"
              saved={defaults.when_made}
              pending={"when_made" in pending}
              refusal={refusalFor("when_made")}
              options={withSaved(WHEN_MADE, defaults.when_made)}
              disabled={locked}
              onCommit={(value, options) => customCommit({ when_made: value }, options)}
            />
          </Field>
          <Field label="What it is" field="is_supply" info={info} error={fieldErrors.is_supply}>
            <BlurSelect
              label="What it is"
              saved={String(defaults.is_supply)}
              pending={"is_supply" in pending}
              refusal={refusalFor("is_supply")}
              options={IS_SUPPLY}
              disabled={locked}
              onCommit={(value, options) => customCommit({ is_supply: value === "true" }, options)}
            />
          </Field>
        </div>
      )}

      <h3 className="mt-6 mb-2 text-[15px]">Fulfilment and policies</h3>
      <div className={DISCOVERY}>
        <span role="status">{lookupStatus(lookups)}</span>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={lookups.pending}
          onClick={() => void lookups.refresh()}
        >
          {lookupAction(lookups)}
        </button>
      </div>
      {lookups.failed && !lookups.pending && (
        <div className="adm-warn mb-4" role="alert">
          <WarningOctagonIcon size={18} />
          <span>
            Your defaults have not changed. Retry to load available choices. You can still edit
            renewal and how your items are made.
            {lookups.problems.length > 0 && (
              <details className="mt-1 block text-[12px]">
                <summary className="cursor-pointer font-semibold">Details</summary>
                {lookups.problems.map((problem) => (
                  <p key={problem} className="m-0 mt-1 [overflow-wrap:anywhere]">
                    {problem}
                  </p>
                ))}
              </details>
            )}
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-6 gap-y-3 phone:grid-cols-[minmax(0,1fr)]">
        <ListField
          label="Production partner"
          field="production_partner"
          pending={"production_partner" in pending}
          refusal={refusalFor("production_partner")}
          saved={defaults.production_partner ?? ""}
          savedLabel={defaults.production_partner ?? ""}
          empty="Not set"
          lookups={lookups}
          available={lookups.etsyAvailable}
          {...{ info, locked, fieldErrors, save: commit }}
          toChange={(value) => ({ production_partner: value || null })}
        />
        <ListField
          label="Preferred print provider"
          field="preferred_print_provider"
          pending={"preferred_print_provider" in pending}
          refusal={refusalFor("preferred_print_provider")}
          saved={shop.preferred_print_provider ?? ""}
          savedLabel={shop.preferred_print_provider ?? ""}
          empty="No preference"
          lookups={lookups}
          available={lookups.printifyAvailable}
          {...{ info, locked, fieldErrors, save: commit }}
          toChange={(value) => ({ preferred_print_provider: value || null })}
        />
        <ListField
          label="Shipping profile"
          field="shipping_profile"
          pending={"shipping_profile" in pending}
          refusal={refusalFor("shipping_profile")}
          saved={defaults.shipping_profile ?? ""}
          savedLabel={defaults.shipping_profile ?? ""}
          empty="Not set"
          lookups={lookups}
          available={lookups.etsyAvailable}
          {...{ info, locked, fieldErrors, save: commit }}
          toChange={(value) => ({ shipping_profile: value || null })}
        />
        <ListField
          label="Return policy"
          field="return_policy"
          pending={"return_policy" in pending}
          refusal={refusalFor("return_policy", (value) => policyKey(value ?? null))}
          saved={policyKey(defaults.return_policy)}
          savedLabel={defaults.return_policy ? describeTerms(defaults.return_policy) : ""}
          empty="Not set"
          lookups={lookups}
          available={lookups.etsyAvailable}
          {...{ info, locked, fieldErrors, save: commit }}
          toChange={(value) => ({ return_policy: policyTerms(value) })}
        />
        <Field label="Renewal" field="renewal" info={info} error={fieldErrors.renewal}>
          <BlurSelect
            label="Renewal"
            saved={defaults.renewal}
            pending={"renewal" in pending}
            refusal={refusalFor("renewal")}
            options={withSaved(RENEWAL, defaults.renewal)}
            disabled={locked}
            onCommit={(value, options) => commit({ renewal: value }, options)}
          />
        </Field>
      </div>
      <p className="m-0 mt-3 text-[12.5px] text-ink-60">
        Made something new on Etsy? The lists refresh when you come back to this tab.
      </p>
    </Panel>
  );
}

function held(shop: ShopSettings, pending: ShopChanges): ShopSettings {
  const { currency, preferred_print_provider, ...defaults } = pending;
  return {
    ...shop,
    currency: currency ?? shop.currency,
    preferred_print_provider:
      "preferred_print_provider" in pending
        ? (preferred_print_provider ?? null)
        : shop.preferred_print_provider,
    listing_defaults: {
      ...shop.listing_defaults,
      ...(defaults as Partial<ShopSettings["listing_defaults"]>),
    },
  };
}

function answerFor(outcome: SaveOutcome | null): Answer {
  if (outcome?.kind === "saved") return "saved";
  return outcome?.kind === "refused" ? "refused" : "unconfirmed";
}

function lookupStatus(lookups: Lookups): string {
  if (lookups.pending) return "Refreshing Etsy and Printify lists…";
  if (lookups.failed) return `Could not reach ${unreachable(lookups)}. Saved choices are shown.`;
  return "Lists refresh when you return to this window.";
}

function lookupAction(lookups: Lookups): string {
  if (lookups.pending) return "Refreshing…";
  return lookups.failed ? "Retry lookups" : "Refresh lists";
}

function unreachable(lookups: Lookups): string {
  if (lookups.lookups === null || (!lookups.etsyAvailable && !lookups.printifyAvailable))
    return "Etsy or Printify";
  return lookups.etsyAvailable ? "Printify" : "Etsy";
}

function withSaved(options: Option[], saved: string, label = saved): Option[] {
  return options.some((o) => o.value === saved) ? options : [...options, { value: saved, label }];
}

function Field({
  label,
  field,
  info,
  error,
  create,
  children,
}: {
  label: string;
  field: string;
  info: InfoState;
  error: string | undefined;
  create?: Creatable;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      <span className="mb-[4px] flex items-center justify-between gap-2 phone:flex-wrap">
        <span className={LABEL_NAME}>
          {label} <Info field={field} info={info} />
        </span>
        {create && (
          <a
            className="inline-flex items-center gap-[4px] text-[12.5px] font-semibold whitespace-nowrap text-accent-700 no-underline hover:underline"
            href={CREATE_LINKS[create].href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {CREATE_LINKS[create].label} <ArrowSquareOutIcon size={12} weight="bold" />
          </a>
        )}
      </span>
      {children}
      {error && <p className="text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}

function ListField({
  label,
  field,
  saved,
  pending,
  refusal,
  savedLabel,
  empty,
  lookups,
  available,
  info,
  locked,
  fieldErrors,
  save,
  toChange,
}: {
  label: string;
  field: Creatable;
  saved: string;
  pending: boolean;
  refusal: Refusal;
  savedLabel: string;
  empty: string;
  lookups: Lookups;
  available: boolean;
  info: InfoState;
  locked: boolean;
  fieldErrors: FieldErrors;
  save: Commit;
  toChange: (value: string) => ShopChanges;
}) {
  const found = lookups.found[field];
  const choices = available ? lookups.choices(field) : [];
  const options: Option[] = choices.map((c) => ({
    value: c.value,
    label: found?.value === c.value ? `${c.label}  · new` : c.label,
  }));
  const missing = saved !== "" && !options.some((o) => o.value === saved);
  if (missing) options.push({ value: saved, label: savedLabel });
  if (saved === "") options.unshift({ value: "", label: empty });
  const where = CREATE_LINKS[field].where;
  const draft = useDraft(saved, pending, refusal, (value, options) => {
    if (found?.value === value) lookups.dismiss(field);
    return save(toChange(value), options);
  });
  return (
    <Field label={label} field={field} info={info} error={fieldErrors[field]} create={field}>
      <DraftSelect label={label} options={options} disabled={locked || !available} draft={draft} />
      {available && missing && (
        <span className="flex items-center gap-[4px] text-[12px] text-danger-700">
          <WarningIcon size={12} weight="bold" /> {savedLabel} is not in the list {where} returned.
          It stays saved until you choose another.
        </span>
      )}
      {available && found && found.value !== saved && (
        <span className="mt-[5px] inline-flex items-center gap-[5px] text-[12.5px] font-semibold text-accent-2-700">
          <SparkleIcon size={13} weight="fill" /> New from {where}: {found.label}
          <button
            type="button"
            className="ml-[6px] cursor-pointer rounded-pill px-[8px] py-0 font-[inherit] text-[12px] leading-[inherit] [font-weight:inherit] text-inherit [background:none] [border:1px_solid_currentColor]"
            disabled={locked}
            onClick={() => draft.chooseAndSend(found.value, found.label)}
          >
            Use it
          </button>
        </span>
      )}
    </Field>
  );
}

type Draft = {
  shown: string;
  label: string | null;
  editLocally: (value: string, label: string) => void;
  sendOnLeave: () => void;
  chooseAndSend: (value: string, label: string) => void;
};

function useDraft(
  saved: string,
  pending: boolean,
  refusal: Refusal,
  onCommit: (value: string, options?: CommitOptions) => Promise<Answer>,
): Draft {
  const [draft, setDraft] = useState<Option | null>(null);
  const edits = useRef(0);
  const sent = useRef<{ value: string; edit: number } | null>(null);
  const refusalAtEdit = useRef<number | null>(null);

  const edit = (value: string, label: string) => {
    edits.current += 1;
    refusalAtEdit.current = refusal(value);
    setDraft({ value, label });
  };
  const send = (value: string) => {
    const refusedAt = refusal(value);
    if ((refusedAt !== null && refusedAt !== refusalAtEdit.current) || (pending && value === saved))
      return;
    const mine = { value, edit: edits.current };
    sent.current = mine;
    void onCommit(value, { unchanged: value === saved }).then((answer) => {
      if (sent.current !== mine) return;
      sent.current = null;
      if ((answer === "saved" || answer === "unchanged") && edits.current === mine.edit)
        setDraft(null);
    });
  };
  return {
    shown: draft?.value ?? saved,
    label: draft?.label ?? null,
    editLocally: edit,
    sendOnLeave: () => {
      if (draft !== null) send(draft.value);
    },
    chooseAndSend: (value, label) => {
      edit(value, label);
      send(value);
    },
  };
}

function BlurSelect({
  label,
  saved,
  pending,
  refusal,
  options,
  disabled,
  onCommit,
}: {
  label: string;
  saved: string;
  pending: boolean;
  refusal: Refusal;
  options: Option[];
  disabled: boolean;
  onCommit: (value: string, options?: CommitOptions) => Promise<Answer>;
}) {
  const draft = useDraft(saved, pending, refusal, onCommit);
  return <DraftSelect label={label} options={options} disabled={disabled} draft={draft} />;
}

function DraftSelect({
  label,
  options,
  disabled,
  draft,
}: {
  label: string;
  options: Option[];
  disabled: boolean;
  draft: Draft;
}) {
  const visible = draft.label === null ? options : withSaved(options, draft.shown, draft.label);
  return (
    <select
      className={SELECT}
      aria-label={label}
      disabled={disabled}
      value={draft.shown}
      onChange={(e) => {
        const select = e.currentTarget;
        draft.editLocally(select.value, select.selectedOptions[0]?.label ?? select.value);
      }}
      onBlur={draft.sendOnLeave}
    >
      {visible.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
