import { describe, expect, it, vi } from "vitest";
import {
  AppTooOld,
  NotCustomOrder,
  StaleExtension,
  appClient,
  type AppClient,
  type CapturedMessage,
} from "../api";
import { INSERT_KEPT_MS, capture, rememberInsert } from "./conversation";
import { runHourly, type HourlyDeps } from "./hourly";
import { memoryStore } from "./store";
import { checkForUpdate } from "./updates";

const RECEIPT = 4271093384;
const buyer = (id: string, text = "hi"): CapturedMessage => ({ id, sender: "buyer", text, at: null });
const seller = (id: string, text = "ok"): CapturedMessage => ({ id, sender: "seller", text, at: null });

/** The app's extension endpoints, recording each call in order. */
function fakeApp(overrides: Partial<AppClient> = {}) {
  const calls: [string, unknown][] = [];
  const app: AppClient = {
    version: async () => ({ version: "b2" }),
    order: async () => {
      throw new Error("unused");
    },
    messages: async (body) => {
      calls.push(["messages", body]);
      return {
        recorded: body.messages.map((m) => m.id),
        duplicates: [],
        classify_run: null,
        attachments: [],
      };
    },
    sent: async (body) => {
      calls.push(["sent", body]);
      return { status: "proof_sent", proof: 1, duplicate: false };
    },
    health: async (body) => {
      calls.push(["health", body]);
      return { report: body, version: "b1", at: "", alert: null };
    },
    image: async () => new Blob(),
    attachment: async (receipt, messageId, url) => {
      calls.push(["attachment", { receipt, messageId, url }]);
      return { status: "photo_check" };
    },
    ...overrides,
  };
  return { app, calls };
}

describe("app client", () => {
  function respond(status: number, body: unknown) {
    return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
  }

  it("sends the build on every checked request, but not when asking for the version", async () => {
    const fetcher = respond(200, { version: "b2" });
    const app = appClient("http://localhost:8000/", "b1", fetcher);

    await app.version();
    await app.order(RECEIPT, "proof");

    const [versionUrl, versionInit] = fetcher.mock.calls[0]!;
    const [orderUrl, orderInit] = fetcher.mock.calls[1]!;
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

  it("fetches attachments from the app's address", async () => {
    const fetcher = respond(200, {});
    await appClient("http://localhost:8000", "b1", fetcher).image("/api/orders/1/images/a/file");
    expect(fetcher.mock.calls[0]![0]).toBe("http://localhost:8000/api/orders/1/images/a/file");
  });
});

describe("capturing a conversation", () => {
  it("reports what the page shows, and its count for the zero-capture alert", async () => {
    const { app, calls } = fakeApp();
    const store = memoryStore();

    await capture({ app, store }, RECEIPT, [buyer("1"), seller("s1")]);
    await capture({ app, store }, null, []);

    expect(calls).toEqual([
      ["health", { page: "conversation", messages: 2 }],
      ["messages", { receipt: RECEIPT, messages: [buyer("1"), seller("s1")] }],
      ["health", { page: "conversation", messages: 0 }],
    ]);
  });

  it("reports the seller's message after Insert proof as that proof, before the capture", async () => {
    const { app, calls } = fakeApp();
    const store = memoryStore();
    await capture({ app, store }, RECEIPT, [buyer("1"), seller("s1")]);
    await rememberInsert(store, RECEIPT, "proof");
    calls.length = 0;

    const proof = { ...seller("s2", "Here is the proof"), at: "2026-12-03T11:05:00.000Z" };
    const report = await capture({ app, store }, RECEIPT, [buyer("1"), seller("s1"), proof]);

    expect(calls.slice(1)).toEqual([
      ["sent", { receipt: RECEIPT, message_id: "s2", kind: "proof", text: "Here is the proof", at: proof.at }],
      ["messages", { receipt: RECEIPT, messages: [buyer("1"), seller("s1"), proof] }],
    ]);
    expect(report.sent).toEqual([{ id: "s2", kind: "proof" }]);

    calls.length = 0;
    await capture({ app, store }, RECEIPT, [buyer("1"), seller("s1"), proof, seller("s3")]);
    expect(calls[1]).toEqual(["sent", { receipt: RECEIPT, message_id: "s3", kind: null, text: "ok", at: null }]);
  });

  it("forgets an insert the seller never sent", async () => {
    const { app, calls } = fakeApp();
    const store = memoryStore();
    await capture({ app, store }, RECEIPT, [seller("s1")]);
    await rememberInsert(store, RECEIPT, "proof", 0);

    await capture({ app, store, now: () => INSERT_KEPT_MS + 1 }, RECEIPT, [seller("s1"), seller("s2")]);

    expect(calls.find(([name]) => name === "sent")).toEqual([
      "sent",
      { receipt: RECEIPT, message_id: "s2", kind: null, text: "ok", at: null },
    ]);
  });

  it("treats the seller messages it first sees as history, not as new sends", async () => {
    const { app, calls } = fakeApp();
    await capture({ app, store: memoryStore() }, RECEIPT, [seller("s1"), buyer("1")]);
    expect(calls.map(([name]) => name)).toEqual(["health", "messages"]);
  });

  it("keeps a send it couldn't report, to report it next time", async () => {
    const store = memoryStore();
    await capture({ app: fakeApp().app, store }, RECEIPT, [seller("s1")]);
    const down = fakeApp({
      sent: async () => {
        throw new Error("not reachable");
      },
    });
    await expect(capture({ app: down.app, store }, RECEIPT, [seller("s1"), seller("s2")])).rejects.toThrow();

    const { app, calls } = fakeApp();
    await capture({ app, store }, RECEIPT, [seller("s1"), seller("s2")]);
    expect(calls.filter(([name]) => name === "sent")).toHaveLength(1);
  });

  it("says when the conversation's order isn't a custom order", async () => {
    const notCustom = async () => {
      throw new NotCustomOrder("404");
    };
    const { app } = fakeApp({ messages: notCustom });
    expect(await capture({ app, store: memoryStore() }, RECEIPT, [buyer("1")])).toMatchObject({
      notCustom: true,
    });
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
    const none = fakeApp({ version: async () => ({ version: null }) });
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
    };
    return { deps, visits };
  }

  const INBOX = "https://www.etsy.com/messages";

  it("opens unread conversations, captures them, then marks them unread again", async () => {
    const { deps, visits } = fakeEtsy({
      [`${INBOX}#studio-assist-refresh`]: {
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
      [`${INBOX}/13#studio-assist-refresh`]: { kind: "thread", receipt: null, messages: [buyer("9")] },
      [`${INBOX}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });

    const result = await runHourly(deps, { force: false });

    expect(visits).toEqual([
      `${INBOX}#studio-assist-refresh`,
      `${INBOX}/11#studio-assist-refresh`,
      `${INBOX}/13#studio-assist-refresh`,
      `${INBOX}#studio-assist-restore`,
    ]);
    expect(deps.health).toHaveBeenCalledWith({ page: "inbox", messages: 0, conversations: 3 });
    expect(deps.capture).toHaveBeenCalledWith(RECEIPT, [buyer("1"), seller("s1"), buyer("2")]);
    expect(deps.capture).toHaveBeenCalledWith(null, [buyer("9")]);
    expect(await deps.store.get("restoreIds")).toEqual(["11", "13"]);
    expect(result).toEqual({ at: 10 * HOUR, unread: 2, opened: 2, replies: 3, restored: true });
    expect(await deps.store.get("lastHourly")).toEqual(result);
    expect(deps.tabs.close).toHaveBeenCalledWith(7);
  });

  it("marks the conversations unread again when a capture fails, and carries on", async () => {
    const { deps, visits } = fakeEtsy({
      [`${INBOX}#studio-assist-refresh`]: {
        kind: "inbox",
        rows: [
          { conversationId: "11", unread: true },
          { conversationId: "13", unread: true },
        ],
      },
      [`${INBOX}/11#studio-assist-refresh`]: { kind: "thread", receipt: RECEIPT, messages: [buyer("1")] },
      [`${INBOX}/13#studio-assist-refresh`]: { kind: "thread", receipt: null, messages: [buyer("9")] },
      [`${INBOX}#studio-assist-restore`]: { kind: "restore", ok: true, results: {} },
    });
    vi.mocked(deps.capture).mockRejectedValueOnce(new Error("The app isn't reachable"));

    const result = await runHourly(deps, { force: true });

    expect(visits.at(-1)).toBe(`${INBOX}#studio-assist-restore`);
    expect(deps.capture).toHaveBeenCalledTimes(2);
    expect(await deps.store.get("restoreIds")).toEqual(["11", "13"]);
    expect(result).toMatchObject({ opened: 2, restored: true, error: "The app isn't reachable" });
  });

  it("skips when the seller had Etsy open in the last hour, unless asked", async () => {
    const { deps, visits } = fakeEtsy({});
    await deps.store.set("lastEtsySeen", 10 * HOUR - 5 * 60_000);

    expect(await runHourly(deps, { force: false })).toEqual({
      at: 10 * HOUR,
      skipped: "Etsy was open in the last hour",
    });
    expect(visits).toEqual([]);
    expect((await runHourly(deps, { force: true })).error).toMatch(/inbox didn't load/);
  });

  it("opens no Etsy tab when the app can't take the check", async () => {
    const { deps, visits } = fakeEtsy({});
    vi.mocked(deps.ready).mockRejectedValueOnce(new AppTooOld());

    const result = await runHourly(deps, { force: true });

    expect(visits).toEqual([]);
    expect(result.error).toMatch(/Update and restart the app/);
    expect(await deps.store.get("hourlyRunning")).toBeUndefined();
  });

  it("reports an inbox that never loaded and closes its tab", async () => {
    const { deps } = fakeEtsy({});
    const result = await runHourly(deps, { force: true });
    expect(result.error).toBe("The Etsy inbox didn't load: signed out, or Etsy changed its page.");
    expect(deps.tabs.close).toHaveBeenCalledWith(7);
    expect(await deps.store.get("hourlyRunning")).toBe(0);
  });
});

describe("photos the buyer attached", () => {
  const url = "https://i.etsystatic.com/biscuit-daylight_fullxfull.jpg";
  const other = "https://i.etsystatic.com/gone.jpg";

  it("downloads each one the app asks for and posts it, past one that fails", async () => {
    const { app, calls } = fakeApp({
      messages: async (body) => ({
        recorded: body.messages.map((m) => m.id),
        duplicates: [],
        classify_run: null,
        attachments: [
          { message_id: "1", url: other },
          { message_id: "1", url },
        ],
      }),
    });
    const download = vi.fn(async (wanted: string) => {
      if (wanted === other) throw new Error("HTTP 404");
      return new Blob(["jpeg"]);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await capture({ app, store: memoryStore(), download }, RECEIPT, [
      { ...buyer("1", ""), attachments: [other, url] },
    ]);

    expect(download.mock.calls.map(([wanted]) => wanted)).toEqual([other, url]);
    expect(calls.filter(([name]) => name === "attachment")).toEqual([
      ["attachment", { receipt: RECEIPT, messageId: "1", url }],
    ]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("posts the photo as a form with the extension's build", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ status: "photo_check" })));
    const app = appClient("http://localhost:8000", "b1", fetcher);

    await app.attachment(RECEIPT, "1", url, new Blob(["jpeg"]));

    const [target, init] = fetcher.mock.calls[0]!;
    expect(target).toBe("http://localhost:8000/api/extension/attachments");
    expect(new Headers(init?.headers).get("X-Extension-Version")).toBe("b1");
    const form = init?.body as FormData;
    expect([form.get("receipt"), form.get("message_id"), form.get("url")]).toEqual([
      String(RECEIPT),
      "1",
      url,
    ]);
    expect(form.get("image")).toBeInstanceOf(Blob);
  });
});
