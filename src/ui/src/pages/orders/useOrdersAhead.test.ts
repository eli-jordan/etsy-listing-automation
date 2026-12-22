import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { orderPageQuery } from "../../api/queries";
import { queryClient } from "../../shell/query";
import { fakeApi } from "../../test/api";
import { listingDetail } from "../../test/listings";
import { orderPage, regularPage } from "../../test/orders";
import { useOrdersAhead } from "./useOrdersAhead";

const HERE = orderPage({ receipt: 1 });
const NEXT = orderPage({ receipt: 2 });
const PREVIOUS = orderPage({ receipt: 3, versions: [], current_version: null });

let asked: string[];
class FakePicture {
  set src(address: string) {
    if (address) asked.push(address);
  }
  decode = () => Promise.resolve();
}

/** A picture on screen that hasn't loaded yet. */
const LOADING = {
  complete: false,
  getBoundingClientRect: () => ({ top: 0, bottom: 10, width: 10 }),
};

beforeEach(() => {
  asked = [];
  vi.stubGlobal("Image", FakePicture);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  };
});

function open(...others: ReturnType<typeof orderPage | typeof regularPage>[]) {
  const server = fakeApi().on("GET", "/api/orders/{receipt}", ({ params }) =>
    others.find((page) => String(page.receipt) === params.receipt),
  );
  const view = renderHook(() =>
    useOrdersAhead(
      HERE.receipt,
      others.map((page) => page.receipt),
    ),
  );
  return { server, view, asks: () => server.taken.map(({ path }) => path) };
}
const showHere = () =>
  act(() => void queryClient.setQueryData(orderPageQuery(HERE.receipt).queryKey, HERE));

describe("the orders either side", () => {
  it("wait for the order on screen, its pictures included", async () => {
    const pictures = vi.spyOn(document, "images", "get");
    pictures.mockReturnValue([LOADING] as never);
    const { view, asks } = open(NEXT, PREVIOUS);
    await act(() => vi.advanceTimersByTimeAsync(500));
    showHere();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(asks()).toEqual([]);
    expect(view.result.current).toBe(false);

    pictures.mockReturnValue([] as never);
    await waitFor(() => expect(asks()).toEqual(["/api/orders/2", "/api/orders/3"]));
    expect(view.result.current).toBe(true);
  });

  it("have the pictures their pages show large held: a proof on its shirt, or the buyer's photo", async () => {
    open(NEXT, PREVIOUS);
    showHere();

    await waitFor(() => expect(asked).toHaveLength(3));
    expect(asked[0]).toMatch(/mockup-preview.*versions%2Fv1\.png.*scale=editor/);
    expect(asked[1]).toMatch(/orders\/2\/versions%2Fv1\.png\?editor=1/);
    expect(asked[2]).toMatch(/orders\/3\/photo%2F1\.jpg\?editor=1/);
  });

  it("have a regular order's item held as its listing shows it", async () => {
    const { server } = open(regularPage({ receipt: 5 }));
    server.on("GET", "/api/listings/{name}", () => listingDetail());
    showHere();

    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toContain("il_570xN");
  });
});
