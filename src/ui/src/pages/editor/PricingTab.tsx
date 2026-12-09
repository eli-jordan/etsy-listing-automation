import { client, dataOf } from "../../api/client";
import { useIsPhone } from "../../phone/usePhone";
import { useData } from "../../shell/query";
import type { ListingDetail, PricingPlanSummary } from "../../types";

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

  return (
    <div className="pricing-tab">
      <fieldset>
        <legend>Pricing</legend>

        <div className="field">
          <label htmlFor="details-pricing-plan">Plan</label>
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
                {detail.pricing_plan_name ?? detail.pricing_plan}
              </option>
            )}
            {plans.map((plan) => (
              <option key={plan.ref} value={plan.ref}>
                {plan.name}
                {plan.compatible || detail.garment_profile === "" ? "" : " (different garment)"}
              </option>
            ))}
          </select>
        </div>

        {detail.resolved_prices.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fit,_minmax(76px,_1fr))] gap-[5px]">
            {detail.resolved_prices.map((price) => {
              const override = detail.prices[price.size];
              const { amount, currency } = splitAmount(override ?? price.amount);
              return (
                <div
                  key={price.size}
                  className="text-center py-[6px] px-[2px] rounded-sm bg-neutral-100"
                >
                  <span className="block text-[10px] font-bold text-ink-55">{price.size}</span>
                  <input
                    className="input w-full mt-[2px] py-[3px] px-[4px] text-center text-[12px] font-semibold phone:min-h-[44px]"
                    type="number"
                    {...(phone ? { inputMode: "decimal" as const } : {})}
                    step="0.01"
                    aria-label={`Price for size ${price.size}`}
                    value={amount}
                    onChange={(event) =>
                      onUpdate({
                        prices: {
                          ...detail.prices,
                          [price.size]: `${event.target.value} ${currency}`,
                        },
                      })
                    }
                    onBlur={onFlush}
                  />
                  <span className="block text-[9.5px] text-ink-55 mt-[2px]">{currency}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-muted">No resolved prices.</p>
        )}
      </fieldset>
    </div>
  );
}
