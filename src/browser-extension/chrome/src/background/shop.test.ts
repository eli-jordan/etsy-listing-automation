// Which app goes with which Etsy pages. The failure that matters most: a message approved on a
// buyer simulator's copy of a real order must never be sent on etsy.com to a real buyer.
import { describe, expect, it } from "vitest";
import type { AppClient } from "../api";
import { ETSY, SENT_UNREAD as SENT } from "../etsy/send";
import { approvedSend, fakeApp } from "./fake-app";
import { jobFor, outboxDone, outboxRunning, startOutbox } from "./outbox";
import { NoShop, noteTab, polledShops, sellersShop, shopOfSendTab, shopOfTab, type ShopDeps } from "./shop";
import { memoryStore } from "./store";

const SELLERS = "http://localhost:8000";
const SIMULATOR = "http://localhost:8100";
const HOUR = 3_600_000;


type Says = boolean | "nothing" | "down";

/** Apps by address, each saying whether it is a buyer simulator, or not answering. */
function chrome(apps: Record<string, Says>, appUrl = SELLERS) {
  let clock = 100 * HOUR;
  let tab = 7;
  const opened: string[] = [];
  const claimed: string[] = [];
  const says = { ...apps };
  const version = (url: string): AppClient["version"] => async () => {
    const said = says[url];
    if (said === "down" || said === undefined) throw new TypeError("Failed to fetch");
    return (said === "nothing" ? { version: "b1" } : { version: "b1", simulator: said }) as Awaited<ReturnType<AppClient["version"]>>;
  };
  const deps: ShopDeps = {
    store: memoryStore(),
    now: () => clock,
    appUrl: async () => appUrl,
    client: (url) =>
      fakeApp({
        version: version(url),
        outboxClaim: async (receipt) => {
          claimed.push(url);
          return { send: approvedSend({ receipt }), claim: `claim-${url}` };
        },
      }).app,
    tabs: {
      open: async (url) => {
        opened.push(url);
        return tab++;
      },
      close: async () => {},
    },
    capture: async () => {},
  };
  return { deps, opened, claimed, says, later: (ms: number) => (clock += ms) };
}

/** Each polled shop starts its approved message, as the minute poll does. */
async function poll(deps: ShopDeps) {
  const shops = await polledShops(deps);
  for (const shop of shops) await startOutbox(shop.outbox, [approvedSend()]);
  return shops;
}

describe("a buyer simulator's approved messages", () => {
  it("go through its own pages when it is the seller's app, never etsy.com", async () => {
    const { deps, opened } = chrome({ [`${SIMULATOR}/`]: true }, `${SIMULATOR}/`);

    const [shop] = await poll(deps);

    expect(shop?.etsy).toBe(SIMULATOR);
    expect(opened).toEqual([`${SIMULATOR}/messages/1489203317#studio-assist-outbox=${approvedSend().receipt}`]);
  });

  it("go through its own pages when Chrome showed one, beside the seller's real shop", async () => {
    const { deps, opened, claimed } = chrome({ [SELLERS]: false, [SIMULATOR]: true });
    await noteTab(deps, `${SIMULATOR}/messages/9000000001`);

    const shops = await poll(deps);

    expect(shops.map((shop) => [shop.appUrl, shop.etsy])).toEqual([[SELLERS, ETSY], [SIMULATOR, SIMULATOR]]);
    expect(claimed).toEqual([SELLERS, SIMULATOR]);
    expect(opened[0]).toMatch(/^https:\/\/www\.etsy\.com\//);
    expect(opened[1]).toMatch(/^http:\/\/localhost:8100\//);
  });

  it("aren't sent at all from a simulator page whose app says it is the real shop", async () => {
    const { deps, opened, claimed } = chrome({ [SELLERS]: "down", [SIMULATOR]: false });
    await noteTab(deps, `${SIMULATOR}/messages/9000000001`);

    expect(await poll(deps)).toEqual([]);

    expect(claimed).toEqual([]);
    expect(opened).toEqual([]);
  });

  it("stop being polled twelve hours after Chrome last showed the simulator", async () => {
    const { deps, later } = chrome({ [SELLERS]: false, [SIMULATOR]: true });
    await noteTab(deps, `${SIMULATOR}/messages/9000000001`);
    later(12 * HOUR);

    expect((await polledShops(deps)).map((shop) => shop.appUrl)).toEqual([SELLERS]);
  });

  it("can't be handed to a tab on etsy.com", async () => {
    const { deps } = chrome({ [SELLERS]: true });

    await expect(shopOfTab(deps, "https://www.etsy.com/messages/1489203317")).rejects.toBeInstanceOf(NoShop);
  });
});

describe("an app that won't say whether it is a buyer simulator", () => {
  it.each<[string, Says]>([["answers without saying", "nothing"], ["doesn't answer", "down"]])(
    "has no shop when it %s, and nothing is claimed",
    async (_how, says) => {
      const { deps, claimed, opened } = chrome({ [SELLERS]: says });

      expect(await poll(deps)).toEqual([]);
      await expect(sellersShop(deps)).rejects.toThrow();
      expect(claimed).toEqual([]);
      expect(opened).toEqual([]);
    },
  );

  it("has no shop for its simulator page either", async () => {
    const { deps } = chrome({ [SIMULATOR]: "nothing" });

    await expect(shopOfTab(deps, `${SIMULATOR}/messages/1`)).rejects.toBeInstanceOf(NoShop);
  });
});

describe("a tab's shop", () => {
  it("is a simulator page's own app, never the seller's", async () => {
    const { deps } = chrome({ [SELLERS]: false, [SIMULATOR]: true });

    const shop = await shopOfTab(deps, `${SIMULATOR}/your/orders/sold?order_id=9000000001`);

    expect([shop.appUrl, shop.etsy, shop.inbox]).toEqual([SIMULATOR, SIMULATOR, `${SIMULATOR}/messages`]);
  });

  it("is the seller's real shop on etsy.com", async () => {
    const { deps } = chrome({ [SELLERS]: false });

    const shop = await shopOfTab(deps, "https://www.etsy.com/messages/1489203317");

    expect([shop.appUrl, shop.etsy, shop.inbox]).toEqual([SELLERS, ETSY, `${ETSY}/messages/all`]);
  });
});

describe("a send's tab", () => {
  it("finds the shop that opened it while that app restarts, so its report is kept", async () => {
    const { deps, says } = chrome({ [SELLERS]: false });
    const [shop] = await poll(deps);
    says[SELLERS] = "down";

    const again = await shopOfSendTab(deps, 7, "https://www.etsy.com/messages/1489203317");

    expect(again.etsy).toBe(ETSY);
    expect((await jobFor(again.outbox, 7))?.claim).toBe(`claim-${SELLERS}`);
    expect(shop?.outbox.etsy).toBe(again.outbox.etsy);
  });

  it("has no shop once on another shop's pages, or once closed", async () => {
    const { deps } = chrome({ [SELLERS]: false });
    const [shop] = await poll(deps);

    await expect(shopOfSendTab(deps, 7, `${SIMULATOR}/messages/1`)).rejects.toBeInstanceOf(NoShop);
    await expect(shopOfSendTab(deps, 8, "https://www.etsy.com/messages/1")).rejects.toBeInstanceOf(NoShop);
    await outboxDone(shop!.outbox, 7, SENT);
    await expect(shopOfSendTab(deps, 7, "https://www.etsy.com/messages/1")).rejects.toBeInstanceOf(NoShop);
  });
});

describe("the reload hold", () => {
  it("lasts while either shop sends, each ending only its own", async () => {
    const { deps } = chrome({ [SELLERS]: false, [SIMULATOR]: true });
    await noteTab(deps, `${SIMULATOR}/messages/9000000001`);
    const [real, simulator] = await poll(deps);

    await outboxDone(simulator!.outbox, 8, SENT);
    expect(await outboxRunning(deps.store, deps.now())).toBe(true);

    await outboxDone(real!.outbox, 7, SENT);
    expect(await outboxRunning(deps.store, deps.now())).toBe(false);
  });
});
