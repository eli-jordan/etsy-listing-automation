import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ListingDetail } from "../../types";
import { PricingTab } from "./PricingTab";
import { listingDetail, fakeListings } from "../../test/listings";
import { onPhone } from "../../test/touch";

afterEach(() => {
  vi.restoreAllMocks();
});

function detail(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({
    design: {},
    pricing_plan_name: "tee-basic",
    resolved_prices: [{ size: "S", amount: "349 NOK" }],
    ...over,
  });
}

describe("PricingTab", () => {
  it("shows the resolved pricing plan and price table", async () => {
    fakeListings().listPricingPlans.mockResolvedValue([
      {
        name: "tee-basic",
        garment_profile: "comfort-colors-1717",
        compatible: true,
        ref: "pricing-plans/tee-basic.yaml",
        prices: { S: "349 NOK" },
      },
    ]);
    render(
      <PricingTab
        detail={detail({ pricing_plan: "pricing-plans/tee-basic.yaml" })}
        onUpdate={vi.fn()}
        onFlush={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Plan")).toHaveValue("pricing-plans/tee-basic.yaml"),
    );
    expect(screen.getByText("tee-basic")).toBeInTheDocument();
    expect(screen.getByLabelText("Price for size S")).toHaveValue(349);
    expect(screen.getByText("NOK")).toBeInTheDocument();
  });

  it("selecting a different pricing plan patches pricing_plan with its ref", async () => {
    const onUpdate = vi.fn();
    const onFlush = vi.fn();
    fakeListings().listPricingPlans.mockResolvedValue([
      {
        name: "tee-basic",
        garment_profile: "comfort-colors-1717",
        compatible: true,
        ref: "pricing-plans/tee-basic.yaml",
        prices: { S: "349 NOK" },
      },
      {
        name: "tee-premium",
        garment_profile: "comfort-colors-1717",
        compatible: true,
        ref: "pricing-plans/tee-premium.yaml",
        prices: { S: "399 NOK" },
      },
    ]);
    render(
      <PricingTab
        detail={detail({ pricing_plan: "pricing-plans/tee-basic.yaml" })}
        onUpdate={onUpdate}
        onFlush={onFlush}
      />,
    );
    await screen.findByText("tee-premium");
    fireEvent.change(screen.getByLabelText("Plan"), {
      target: { value: "pricing-plans/tee-premium.yaml" },
    });
    expect(onUpdate).toHaveBeenCalledWith({ pricing_plan: "pricing-plans/tee-premium.yaml" });
    expect(onFlush).toHaveBeenCalled();
  });

  it("editing a size's price writes a per-size override", async () => {
    const onUpdate = vi.fn();
    render(<PricingTab detail={detail()} onUpdate={onUpdate} onFlush={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Price for size S"), { target: { value: "399" } });
    expect(onUpdate).toHaveBeenCalledWith({ prices: { S: "399 NOK" } });
  });

  it("asks a phone for the decimal keyboard, which iOS gives a number field only on request", () => {
    onPhone();
    try {
      render(<PricingTab detail={detail()} onUpdate={vi.fn()} onFlush={vi.fn()} />);
      expect(screen.getByLabelText("Price for size S")).toHaveAttribute("inputmode", "decimal");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe("on a phone", () => {
    const PLANS = [
      {
        name: "break-even-comfort-colors-1717",
        garment_profile: "comfort-colors-1717",
        compatible: true,
        ref: "pricing-plans/break-even-comfort-colors-1717.yaml",
        prices: { S: "282 NOK", "3XL": "336 NOK" },
      },
      {
        name: "medium-profit-comfort-colors-1717",
        garment_profile: "comfort-colors-1717",
        compatible: true,
        ref: "pricing-plans/medium-profit-comfort-colors-1717.yaml",
        prices: { S: "349 NOK", "3XL": "402 NOK" },
      },
    ];
    const phoneDetail = detail({
      garment_profile: "comfort-colors-1717",
      pricing_plan: "pricing-plans/medium-profit-comfort-colors-1717.yaml",
      pricing_plan_name: "medium-profit-comfort-colors-1717",
      resolved_prices: [
        { size: "S", amount: "349 NOK" },
        { size: "3XL", amount: "402 NOK" },
      ],
    });

    it("picks a plan by its file name and price range", async () => {
      onPhone();
      const onUpdate = vi.fn();
      fakeListings().listPricingPlans.mockResolvedValue(PLANS);
      try {
        render(<PricingTab detail={phoneDetail} onUpdate={onUpdate} onFlush={vi.fn()} />);
        const plan = screen.getByLabelText("Pricing plan");
        await screen.findByRole("option", {
          name: "medium-profit-comfort-colors-1717 · 349–402 NOK",
        });
        expect(plan).toHaveValue("pricing-plans/medium-profit-comfort-colors-1717.yaml");
        expect(
          screen.getByRole("option", { name: "break-even-comfort-colors-1717 · 282–336 NOK" }),
        ).toBeVisible();
        fireEvent.change(plan, {
          target: { value: "pricing-plans/break-even-comfort-colors-1717.yaml" },
        });
        expect(onUpdate).toHaveBeenCalledWith({
          pricing_plan: "pricing-plans/break-even-comfort-colors-1717.yaml",
        });
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("gives each size a row and says a typed price is the listing's own", () => {
      onPhone();
      try {
        render(<PricingTab detail={phoneDetail} onUpdate={vi.fn()} onFlush={vi.fn()} />);
        expect(screen.queryByRole("group", { name: "Pricing" })).toBeNull();
        const prices = screen.getByRole("group", { name: "Prices" });
        expect(within(prices).getByLabelText("Price for size S")).toHaveValue(349);
        expect(within(prices).getByLabelText("Price for size 3XL")).toHaveValue(402);
        expect(within(prices).getByText("from Medium profit")).toBeVisible();
        expect(screen.getByText(/Typing a price makes it this listing’s own/)).toBeVisible();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  it("does not claim every plan is for a different garment when none is chosen", async () => {
    fakeListings().listPricingPlans.mockResolvedValue([
      {
        name: "tee-basic",
        garment_profile: "comfort-colors-1717",
        compatible: false,
        ref: "r",
        prices: {},
      },
    ]);
    render(
      <PricingTab detail={detail({ garment_profile: "" })} onUpdate={vi.fn()} onFlush={vi.fn()} />,
    );

    const option = await screen.findByRole("option", { name: "tee-basic" });
    expect(option).toBeInTheDocument();
    expect(screen.queryByText(/different garment/)).toBeNull();
  });
});
