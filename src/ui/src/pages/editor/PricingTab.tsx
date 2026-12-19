import { client, dataOf } from "../../api/client";
import { useIsPhone } from "../../phone/usePhone";
import { useData } from "../../shell/query";
import type { ListingDetail, PricingPlanSummary } from "../../types";
import { planLabel, priceRange } from "./pricing";

/** A `PriceField`'s `"<amount> <CURRENCY>"`, split into an editable amount and
 * the workspace's currency, which this field does not change. */
function splitAmount(raw: string): { amount: string; currency: string } {
  const [amount, currency] = raw.split(" ");
  return { amount: amount ?? "", currency: currency ?? "" };
}

interface Props {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
}

const NO_PLANS: PricingPlanSummary[] = [];

export function PricingTab({ detail, onUpdate, onFlush }: Props) {
  const plans =
    useData({
      queryKey: ["pricing-plans", detail.garment_profile],
      queryFn: () =>
        dataOf(
          client.GET("/api/pricing-plans", {
            params: { query: { garment_profile: detail.garment_profile } },
          }),
        ).catch(() => NO_PLANS),
    }).data ?? NO_PLANS;
  const phone = useIsPhone();
  const garment = detail.garment_profile;
  /** A plan's name as the picker shows it: its file name on a desktop, its words and price
   * range on a phone. */
  const planName = (name: string, prices: Record<string, string>) => {
    if (!phone) return name;
    const range = priceRange(Object.values(prices));
    return range === null ? planLabel(name, garment) : `${planLabel(name, garment)} · ${range}`;
  };

  const planSelect = (label: string) => (
    <div className="field">
      {phone ? (
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor="details-pricing-plan">{label}</label>
          <span className="hint">
            {priceRange(detail.resolved_prices.map((price) => price.amount))}
          </span>
        </div>
      ) : (
        <label htmlFor="details-pricing-plan">{label}</label>
      )}
      <select
        id="details-pricing-plan"
        className="input"
        value={detail.pricing_plan ?? ""}
        onChange={(event) => {
          onUpdate({ pricing_plan: event.target.value || null });
          onFlush();
        }}
      >
        {detail.pricing_plan === null && <option value="">No plan selected</option>}
        {detail.pricing_plan !== null && !plans.some((p) => p.ref === detail.pricing_plan) && (
          <option value={detail.pricing_plan}>
            {detail.pricing_plan_name
              ? planName(detail.pricing_plan_name, {})
              : detail.pricing_plan}
          </option>
        )}
        {plans.map((plan) => (
          <option key={plan.ref} value={plan.ref}>
            {planName(plan.name, plan.prices)}
            {plan.compatible || garment === "" ? "" : " (different garment)"}
          </option>
        ))}
      </select>
    </div>
  );

  const priceInput = (size: string, amount: string, currency: string, className: string) => (
    <input
      className={`input ${className}`}
      type="number"
      {...(phone ? { inputMode: "decimal" as const } : {})}
      step="0.01"
      aria-label={`Price for size ${size}`}
      value={amount}
      onChange={(event) =>
        onUpdate({ prices: { ...detail.prices, [size]: `${event.target.value} ${currency}` } })
      }
      onBlur={onFlush}
    />
  );

  const sized = detail.resolved_prices.map((price) => ({
    size: price.size,
    ...splitAmount(detail.prices[price.size] ?? price.amount),
  }));
  const none = <p className="text-ink-soft">No resolved prices.</p>;

  if (phone) {
    const plan = detail.pricing_plan_name;
    return (
      <div className="pricing-tab flex flex-col gap-4">
        {planSelect("Pricing plan")}
        {sized.length > 0 ? (
          <div
            role="group"
            aria-labelledby="pricing-prices"
            className="field m-0 flex flex-col gap-2"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span id="pricing-prices" className="text-md">
                Prices
              </span>
              <span className="hint">
                {plan ? `from ${planLabel(plan, garment)}` : "typed by you"}
              </span>
            </div>
            {sized.map(({ size, amount, currency }) => (
              <div key={size} className="grid grid-cols-[56px_1fr_auto] items-center gap-3">
                <span className="font-semibold">{size}</span>
                {priceInput(size, amount, currency, "min-h-[44px]")}
                <span className="text-sm text-ink-soft">{currency}</span>
              </div>
            ))}
          </div>
        ) : (
          none
        )}
        <p className="hint m-0">
          Typing a price makes it this listing&rsquo;s own; the plan&rsquo;s other sizes stay as
          they are.
        </p>
      </div>
    );
  }

  return (
    <div className="pricing-tab">
      <fieldset>
        <legend>Pricing</legend>

        {planSelect("Plan")}

        {sized.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fit,_minmax(76px,_1fr))] gap-[5px]">
            {sized.map(({ size, amount, currency }) => (
              <div key={size} className="text-center py-[6px] px-[2px] rounded-sm bg-neutral-100">
                <span className="block text-2xs font-bold text-ink-soft">{size}</span>
                {priceInput(
                  size,
                  amount,
                  currency,
                  "w-full mt-[2px] py-[3px] px-[4px] text-center text-sm font-semibold",
                )}
                <span className="block text-2xs text-ink-soft mt-[2px]">{currency}</span>
              </div>
            ))}
          </div>
        ) : (
          none
        )}
      </fieldset>
    </div>
  );
}
