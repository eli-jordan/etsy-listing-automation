import { describe, expect, it, vi } from "vitest";
import {
  AppTooOld,
  NotCustomOrder,
  StaleExtension,
  appClient,
  type CapturedMessage,
} from "../api";
import { RECEIPT, buyer, fakeApp, seller } from "./fake-app";
import { restoreIds, runHourly, runSendWatch, type HourlyDeps } from "./hourly";
import { memoryStore } from "./store";
import { checkForUpdate } from "./updates";

const PHOTO = "https://i.etsystatic.com/biscuit-daylight_fullxfull.jpg";

describe("app client", () => {
  function respond(status: number, body: unknown) {
    return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
  }

  it("sends the build on every checked request, but not when asking for the version", async () => {
    const fetcher = respond(200, { version: "b2" });
    const app = appClient("http://localhost:8000/", "b1", fetcher);

    await app.version();
    await app.order(RECEIPT, "proof");
    await app.needsYou();

    const [versionUrl, versionInit] = fetcher.mock.calls[0]!;
    const [orderUrl, orderInit] = fetcher.mock.calls[1]!;
    const [needsYouUrl, needsYouInit] = fetcher.mock.calls[2]!;
    expect(needsYouUrl).toBe("http://localhost:8000/api/extension/needs-you");
    expect(new Headers(needsYouInit!.headers).get("X-Extension-Version")).toBe("b1");
    expect(versionUrl).toBe("http://localhost:8000/api/extension/version");
    expect(new Headers(versionInit!.headers).has("X-Extension-Version")).toBe(false);
    expect(orderUrl).toBe(`http://localhost:8000/api/extension/orders/${RECEIPT}?message=proof`);
    expect(new Headers(orderInit!.headers).get("X-Extension-Version")).toBe("b1");
  });

  it("turns the app's 409 into a stale build and 404 into a non-custom order", async () => {
    const stale = { detail: { message: "Extension out of date, reloading", expected: "b2", got: "b1" } };
    await expect(appClient("http://a", "b1", respond(409, stale)).health({ page: "inbox", messages: 0 }))
      .rejects.toEqual(new StaleExtension(stale.detail));
    await expect(appClient("http://a", "b1", respond(404, {})).order(1)).rejects.toBeInstanceOf(
      NotCustomOrder,
    );
  });

  it("says an app without the extension's routes needs updating, not that the order isn't custom", async () => {
    const missing = respond(404, { detail: "Not Found" });
    await expect(appClient("http://a", "b1", missing).order(1)).rejects.toBeInstanceOf(AppTooOld);
    await expect(appClient("http://a", "b1", respond(405, {})).health({ page: "inbox", messages: 0 }))
      .rejects.toBeInstanceOf(AppTooOld);
    const noOrder = respond(404, { detail: "no custom order 1" });
    await expect(appClient("http://a", "b1", noOrder).order(1)).rejects.toBeInstanceOf(NotCustomOrder);
  });

  it("tells a refusal's 409 from a stale build's", async () => {
    const refused = { detail: "order 1: proof_sent cannot leave approved" };
    const answer = appClient("http://a", "b1", respond(409, refused)).sent({
      receipt: 1,
      message_id: "m",
      kind: null,
      text: "",
      at: null,
    });
    await expect(answer).rejects.not.toBeInstanceOf(StaleExtension);
    await expect(answer).rejects.toThrow("cannot leave approved");
  });

  it("asks for the ship-by note and reports the date Etsy took", async () => {
    const fetcher = respond(200, { to: 1798498740, note: "Hi" });
    const app = appClient("http://a", "b1", fetcher);

    await app.shipByNote(1, 1798498740);
    await app.shipByMoved(1, 1798498740);

    expect(fetcher.mock.calls[0]![0]).toBe("http://a/api/extension/orders/1/ship-by?to=1798498740");
    expect(fetcher.mock.calls[1]![0]).toBe("http://a/api/extension/orders/1/ship-by");
    expect(fetcher.mock.calls[1]![1]).toMatchObject({ method: "POST", body: '{"to":1798498740}' });
  });

  it("fetches attachments from the app's address", async () => {
    const fetcher = respond(200, {});
    await appClient("http://localhost:8000", "b1", fetcher).image("/api/orders/1/proof-design/v1");
    expect(fetcher.mock.calls[0]![0]).toBe("http://localhost:8000/api/orders/1/proof-design/v1");
  });

  it("posts the photo as a form with the extension's build", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ status: "photo_check" })));
    const app = appClient("http://localhost:8000", "b1", fetcher);

    await app.attachment(RECEIPT, "1", PHOTO, new Blob(["jpeg"]));

    const [target, init] = fetcher.mock.calls[0]!;
    expect(target).toBe("http://localhost:8000/api/extension/attachments");
    expect(new Headers(init?.headers).get("X-Extension-Version")).toBe("b1");
    const form = init?.body as FormData;
    expect([form.get("receipt"), form.get("message_id"), form.get("url")]).toEqual([
      String(RECEIPT),
      "1",
      PHOTO,
    ]);
    expect(form.get("image")).toBeInstanceOf(Blob);
  });
});

describe("staying on the app's build", () => {
  const deps = (over: Partial<Parameters<typeof checkForUpdate>[0]> = {}) => ({
    app: fakeApp().app,
    store: memoryStore(),
    loaded: "b1",
    now: () => 1_000_000,
    reload: vi.fn(),
    busy: () => false,
    ...over,
  });

  it("reloads when the app has another build, and not when it has this one", async () => {
    const stale = deps();
    expect(await checkForUpdate(stale)).toBe("reloading");
    expect(stale.reload).toHaveBeenCalledOnce();

    const current = deps({ loaded: "b2" });
    expect(await checkForUpdate(current)).toBe("current");
    expect(current.reload).not.toHaveBeenCalled();
  });

  it("does nothing before any build, or when the app can't be reached", async () => {
    const none = fakeApp({ version: async () => ({ version: null, simulator: false }) });
    expect(await checkForUpdate(deps({ app: none.app }))).toBe("current");
    const down = fakeApp({
      version: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    expect(await checkForUpdate(deps({ app: down.app }))).toBe("unknown");
  });

  it("waits for an Insert proof in progress", async () => {
    const inserting = deps({ busy: () => true });
    expect(await checkForUpdate(inserting)).toBe("deferred");
    expect(inserting.reload).not.toHaveBeenCalled();
  });

  it("doesn't reload in a loop when a reload didn't bring the app's build", async () => {
    const store = memoryStore();
    await checkForUpdate(deps({ store }));
    const again = deps({ store, now: () => 1_000_000 + 60_000 });
    expect(await checkForUpdate(again)).toBe("current");
    expect(again.reload).not.toHaveBeenCalled();
    const later = deps({ store, now: () => 1_000_000 + 11 * 60_000 });
    expect(await checkForUpdate(later)).toBe("reloading");
  });
});

describe("the hourly check", () => {
  const HOUR = 3_600_000;

  /** A background tab whose content script reports what each Etsy page shows. */
  function fakeEtsy(pages: Record<string, unknown>) {
    const visits: string[] = [];
    let url = "";
    const deps: HourlyDeps = {
      store: memoryStore(),
      now: () => 10 * HOUR,
      tabs: {
        open: async (to) => {
          url = to;
          visits.push(to);
          return 7;
        },
        go: async (_tab, to) => {
          url = to;
          visits.push(to);
        },
        close: vi.fn(async () => {}),
      },
      next: async (_tab, kind) => {
        await Promise.resolve();
        const page = pages[url] as { kind: string } | undefined;
        return page?.kind === kind ? (page as never) : null;
      },
      capture: vi.fn(async (_receipt: number | null, messages: CapturedMessage[]) => ({
        recorded: messages.map((m) => m.id),
        sent: [],
        notCustom: false,
      })),
      health: vi.fn(async () => {}),
      ready: vi.fn(async () => {}),
      inbox: "https://www.etsy.com/messages/all",
    };
    return { deps, visits };
  }

  const INBOX = "https://www.etsy.com/messages";
  const ALL_MESSAGES = `${INBOX}/all`;

  it("finds a conversation listed only under All Messages", async () => {
    const { deps } = fakeEtsy({
      [`${INBOX}#studio-assist-refresh`]: { kind: "inbox", rows: [] },
      [`${ALL_MESSAGES}#studio-assist-refresh`]: {
        kind: "inbox",
        rows: [{ conversationId: "12", unread: true }],
      },
      [`${INBOX}/12#studio-assist-refresh`]: {
        kind: "thread", receipt: RECEIPT, messages: [buyer("2")], historyPending: false,
      },
      [`${ALL_MESSAGES}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });

    const result = await runHourly(deps);

    expect(deps.capture).toHaveBeenCalledWith(RECEIPT, [buyer("2")], "12", true);
    expect(result).toMatchObject({ opened: 1, unread: 1, restored: true });
  });

  it("captures All Messages and restores the original unread marks", async () => {
    const { deps, visits } = fakeEtsy({
      [`${ALL_MESSAGES}#studio-assist-refresh`]: {
        kind: "inbox",
        rows: [
          { conversationId: "11", unread: true },
          { conversationId: "12", unread: false },
          { conversationId: "13", unread: true },
        ],
      },
      [`${INBOX}/11#studio-assist-refresh`]: {
        kind: "thread",
        receipt: RECEIPT,
        messages: [buyer("1"), seller("s1"), buyer("2")],
      },
      [`${INBOX}/12#studio-assist-refresh`]: { kind: "thread", receipt: RECEIPT, messages: [seller("s2")] },
      [`${INBOX}/13#studio-assist-refresh`]: { kind: "thread", receipt: null, messages: [buyer("9")] },
      [`${ALL_MESSAGES}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });

    const result = await runHourly(deps);

    expect(visits).toEqual([
      `${ALL_MESSAGES}#studio-assist-refresh`,
      `${INBOX}/11#studio-assist-refresh`,
      `${INBOX}/12#studio-assist-refresh`,
      `${INBOX}/13#studio-assist-refresh`,
      `${ALL_MESSAGES}#studio-assist-restore`,
    ]);
    expect(deps.health).toHaveBeenCalledWith({ page: "inbox", messages: 0, conversations: 3 });
    expect(deps.capture).toHaveBeenCalledWith(RECEIPT, [buyer("1"), seller("s1"), buyer("2")], "11", false);
    expect(deps.capture).toHaveBeenCalledWith(null, [buyer("9")], "13", false);
    expect(await restoreIds(deps.store)).toEqual(["11", "13"]);
    expect(result).toEqual({ at: 10 * HOUR, unread: 2, opened: 3, replies: 3, restored: true });
    expect(await deps.store.get("lastHourly")).toEqual(result);
    expect(deps.tabs.close).toHaveBeenCalledWith(7);
  });

  it("checks a buyer simulator's inbox instead of Etsy's when given one", async () => {
    const SIM = "http://localhost:8100/messages";
    const { deps, visits } = fakeEtsy({
      [`${SIM}#studio-assist-refresh`]: { kind: "inbox", rows: [{ conversationId: "9000000001", unread: true }] },
      [`${SIM}/9000000001#studio-assist-refresh`]: { kind: "thread", receipt: 9000000001, messages: [buyer("1")] },
      [`${SIM}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });

    const result = await runHourly({ ...deps, inbox: SIM });

    expect(visits).toEqual([
      `${SIM}#studio-assist-refresh`,
      `${SIM}/9000000001#studio-assist-refresh`,
      `${SIM}#studio-assist-restore`,
    ]);
    expect(result.restored).toBe(true);
  });

  it("checks already-read conversations on schedule even after the seller opened Etsy", async () => {
    const { deps } = fakeEtsy({
      [`${ALL_MESSAGES}#studio-assist-refresh`]: {
        kind: "inbox",
        rows: [
          { conversationId: "11", unread: true },
          { conversationId: "12", unread: false },
        ],
      },
      [`${INBOX}/11#studio-assist-refresh`]: { kind: "thread", receipt: RECEIPT, messages: [buyer("1")] },
      [`${INBOX}/12#studio-assist-refresh`]: {
        kind: "thread", receipt: RECEIPT, messages: [seller("2")], historyPending: false,
      },
      [`${ALL_MESSAGES}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });

    await deps.store.set("lastEtsySeen", 10 * HOUR - 5 * 60_000);

    const result = await runHourly(deps);

    expect(deps.capture).toHaveBeenCalledWith(RECEIPT, [seller("2")], "12", true);
    expect(await restoreIds(deps.store)).toEqual(["11"]);
    expect(result).toMatchObject({ opened: 2, unread: 1, restored: true });
  });

  it("captures the next All Messages page and restores unread marks there", async () => {
    const nextPage = `${ALL_MESSAGES}?page=2`;
    const { deps, visits } = fakeEtsy({
      [`${ALL_MESSAGES}#studio-assist-refresh`]: { kind: "inbox", rows: [], nextPage },
      [`${nextPage}#studio-assist-refresh`]: {
        kind: "inbox",
        rows: [{ conversationId: "12", unread: true }],
        nextPage: ALL_MESSAGES,
      },
      [`${INBOX}/12#studio-assist-refresh`]: { kind: "thread", receipt: RECEIPT, messages: [buyer("2")] },
      [`${nextPage}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });

    const result = await runHourly(deps);

    expect(visits.at(-1)).toBe(`${nextPage}#studio-assist-restore`);
    expect(deps.capture).toHaveBeenCalledWith(RECEIPT, [buyer("2")], "12", false);
    expect(result).toMatchObject({ opened: 1, unread: 1, restored: true });
  });

  it("marks the conversations unread again when a capture fails, and carries on", async () => {
    const { deps, visits } = fakeEtsy({
      [`${ALL_MESSAGES}#studio-assist-refresh`]: {
        kind: "inbox",
        rows: [
          { conversationId: "11", unread: true },
          { conversationId: "13", unread: true },
        ],
      },
      [`${INBOX}/11#studio-assist-refresh`]: { kind: "thread", receipt: RECEIPT, messages: [buyer("1")] },
      [`${INBOX}/13#studio-assist-refresh`]: { kind: "thread", receipt: null, messages: [buyer("9")] },
      [`${ALL_MESSAGES}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });
    vi.mocked(deps.capture).mockRejectedValueOnce(new Error("The app isn't reachable"));

    const result = await runHourly(deps);

    expect(visits.at(-1)).toBe(`${ALL_MESSAGES}#studio-assist-restore`);
    expect(deps.capture).toHaveBeenCalledTimes(2);
    expect(await restoreIds(deps.store)).toEqual(["11", "13"]);
    expect(result).toMatchObject({ opened: 2, restored: true, error: "The app isn't reachable" });
  });

  it("opens no Etsy tab when the app can't take the check", async () => {
    const { deps, visits } = fakeEtsy({});
    vi.mocked(deps.ready).mockRejectedValueOnce(new AppTooOld());

    const result = await runHourly(deps);

    expect(visits).toEqual([]);
    expect(result.error).toMatch(/Update and restart the app/);
    expect(await deps.store.get("hourlyRunning")).toBeUndefined();
  });

  it("reports an inbox that never loaded and closes its tab", async () => {
    const { deps } = fakeEtsy({});
    const result = await runHourly(deps);
    expect(result.error).toBe("The Etsy inbox didn't load: signed out, or Etsy changed its page.");
    expect(deps.tabs.close).toHaveBeenCalledWith(7);
    expect(await deps.store.get("hourlyRunning")).toBe(0);
  });

  describe("after a send the extension couldn't see", () => {
    const inbox = {
      kind: "inbox",
      rows: ["21", "22", "23", "24", "25"].map((id) => ({ conversationId: id, unread: id === "22" })),
    };
    const thread = (receipt: number | null) => ({ kind: "thread", receipt, messages: [seller("s")], historyPending: false });

    it("checks only the inbox's newest threads while the order's conversation is unknown", async () => {
      const { deps, visits } = fakeEtsy({
        [`${ALL_MESSAGES}#studio-assist-refresh`]: inbox,
        [`${INBOX}/21#studio-assist-refresh`]: thread(RECEIPT),
        [`${INBOX}/22#studio-assist-refresh`]: thread(null),
        [`${INBOX}/23#studio-assist-refresh`]: thread(null),
        [`${ALL_MESSAGES}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
      });

      const result = await runSendWatch(deps, { conversations: [], new_conversation: true });

      expect(visits).toEqual([
        `${ALL_MESSAGES}#studio-assist-refresh`,
        `${INBOX}/21#studio-assist-refresh`,
        `${INBOX}/22#studio-assist-refresh`,
        `${INBOX}/23#studio-assist-refresh`,
        `${ALL_MESSAGES}#studio-assist-restore`,
      ]);
      expect(await restoreIds(deps.store)).toEqual(["22"]);
      expect(result).toMatchObject({ opened: 3, unread: 1, restored: true });
      expect(await deps.store.get("lastHourly")).toBeUndefined();
      expect(deps.tabs.close).toHaveBeenCalledWith(7);
    });

    it("checks a known conversation, even one off the inbox's first page", async () => {
      const { deps, visits } = fakeEtsy({
        [`${ALL_MESSAGES}#studio-assist-refresh`]: inbox,
        [`${INBOX}/24#studio-assist-refresh`]: thread(RECEIPT),
        [`${INBOX}/99#studio-assist-refresh`]: thread(RECEIPT + 1),
      });

      await runSendWatch(deps, { conversations: [24, 99], new_conversation: false });

      expect(visits).toEqual([
        `${ALL_MESSAGES}#studio-assist-refresh`,
        `${INBOX}/24#studio-assist-refresh`,
        `${INBOX}/99#studio-assist-refresh`,
      ]);
    });

    it("opens nothing when no send is watched, or a check is already running", async () => {
      const { deps, visits } = fakeEtsy({});

      expect(await runSendWatch(deps, { conversations: [], new_conversation: false })).toBeNull();
      await deps.store.set("hourlyRunning", 10 * HOUR - 1);
      expect(await runSendWatch(deps, { conversations: [5], new_conversation: false })).toMatchObject({
        skipped: "A check is already running",
      });
      expect(visits).toEqual([]);
    });
  });
});
