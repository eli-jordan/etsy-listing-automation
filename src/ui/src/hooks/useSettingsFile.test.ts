import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { type FileSave, useSettingsFile } from "./useSettingsFile";

/* The saves of a settings file, through the hook's own interface: the endpoint is a script the
   test answers one request at a time, so ordering, revisions and every failure kind are
   observable without a page. */

type Changes = Record<string, unknown>;
type Doc = { revision: string; name?: string };
type SaveOutcome = FileSave<Doc>;
type Request = {
  revision: string;
  changes: Changes;
  answer: (outcome: SaveOutcome) => Promise<void>;
  fail: (message: string) => Promise<void>;
};

const SAVED = (revision: string): SaveOutcome => ({ kind: "saved", file: { revision } });

function nth(requests: Request[], index: number): Request {
  const request = requests[index];
  if (!request) throw new Error(`request ${index} was never sent`);
  return request;
}

async function mount({ adoptSaved = false } = {}) {
  const requests: Request[] = [];
  const send = vi.fn(
    (revision: string, changes: Changes) =>
      new Promise<SaveOutcome>((resolve, reject) => {
        requests.push({
          revision,
          changes,
          answer: (outcome) => act(async () => resolve(outcome)),
          fail: (message) => act(async () => reject(new Error(message))),
        });
      }),
  );
  const load = vi.fn<() => Promise<Doc>>().mockResolvedValue({ revision: "r1" });
  const file = {
    key: ["settings-file-test"],
    load,
    send,
    readFailed: "could not read",
    saveFailed: "could not save",
    adoptSaved,
  };
  const hook = renderHook(() => useSettingsFile(file), { wrapper: StrictMode });
  await waitFor(() => expect(hook.result.current.loadedVersion).toBe(1));
  // StrictMode mounts twice; the two share one read.
  expect(load).toHaveBeenCalledTimes(1);

  const queue = () => hook.result.current;
  return {
    queue,
    requests,
    send,
    load,
    /** Saves as a control would; a failed request's rejection is the caller's to ignore. */
    save(changes: Changes, options?: { retain?: boolean }) {
      let saved!: Promise<SaveOutcome | null>;
      act(() => {
        saved = queue().save(changes, options);
      });
      saved.catch(() => undefined);
      return saved;
    },
    retry() {
      act(() => queue().retry());
    },
    /** Waits until the queue has sent `count` requests in all. */
    sent: (count: number) => waitFor(() => expect(requests).toHaveLength(count)),
  };
}

describe("useSettingsFile saves", () => {
  it("sends one save at a time, each naming the revision the previous answer carried", async () => {
    const { save, requests, sent, queue } = await mount({ adoptSaved: true });
    save({ renewal: "auto" });
    save({ who_made: "collective" });
    await sent(1);
    expect(queue().status).toEqual({ kind: "saving" });

    await nth(requests, 0).answer(SAVED("r2"));
    await sent(2);
    expect(requests.map(({ revision, changes }) => [revision, changes])).toEqual([
      ["r1", { renewal: "auto" }],
      ["r2", { who_made: "collective" }],
    ]);
    expect(queue().status).toEqual({ kind: "saving" });

    await nth(requests, 1).answer(SAVED("r3"));
    expect(queue().status).toEqual({ kind: "saved" });
    // The file each save answered with is the one on show.
    expect(queue().file).toEqual({ revision: "r3" });
  });

  it("holds a key's newest unanswered value as pending until that save is answered", async () => {
    const { save, requests, sent, queue } = await mount();
    save({ renewal: "auto" });
    save({ renewal: "manual" });
    expect(queue().pending).toEqual({ renewal: "manual" });

    await sent(1);
    await nth(requests, 0).answer(SAVED("r2"));
    expect(queue().pending).toEqual({ renewal: "manual" });

    await sent(2);
    await nth(requests, 1).answer(SAVED("r3"));
    expect(queue().pending).toEqual({});
  });

  it("keeps a failed key failed through a sibling's success and retries exactly that key", async () => {
    const { save, retry, requests, sent, queue } = await mount();
    save({ renewal: "auto" });
    await sent(1);
    await nth(requests, 0).fail("network down");
    expect(queue().status).toEqual({ kind: "error", message: "network down" });

    save({ who_made: "collective" });
    await sent(2);
    await nth(requests, 1).answer(SAVED("r2"));
    expect(queue().status).toEqual({ kind: "error", message: "network down" });

    retry();
    await sent(3);
    // The failed request wrote nothing; the retry names the sibling's revision.
    expect(requests[2]).toMatchObject({ revision: "r2", changes: { renewal: "auto" } });
    await nth(requests, 2).answer(SAVED("r3"));
    expect(queue().status).toEqual({ kind: "saved" });
  });

  it("tracks a section leaf by leaf: a refused leaf survives a sibling's success", async () => {
    const { save, retry, requests, sent, queue } = await mount();
    save({ follow_ups: { signature: "Eli", delivered: { after_days: 0 } } });
    await sent(1);
    await nth(requests, 0).answer({
      kind: "refused",
      message: "bad",
      fieldErrors: { "follow_ups.delivered.after_days": "at least 1" },
    });
    // Only the refused leaf is held as refused; the signature was just not written.
    expect(queue().refusal("follow_ups")).toEqual({
      patch: { follow_ups: { delivered: { after_days: 0 } } },
      attempt: 1,
    });

    save({ follow_ups: { signature: "Eli J" } });
    await sent(2);
    await nth(requests, 1).answer(SAVED("r2"));
    // Saving the signature again answers its own leaf, not the refused delay.
    expect(queue().fieldErrors).toEqual({ "follow_ups.delivered.after_days": "at least 1" });
    expect(queue().pending).toEqual({});

    retry();
    await sent(3);
    expect(requests[2]?.changes).toEqual({ follow_ups: { delivered: { after_days: 0 } } });
  });

  it("lets a newer save of a failed key supersede its failure", async () => {
    const { save, retry, requests, sent, queue, send } = await mount();
    save({ renewal: "auto" });
    await sent(1);
    await nth(requests, 0).fail("network down");

    save({ renewal: "manual" });
    await sent(2);
    await nth(requests, 1).answer(SAVED("r2"));
    expect(queue().status).toEqual({ kind: "saved" });
    retry();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("discards only a key's failure and never cancels a queued write", async () => {
    const { save, retry, requests, sent, queue } = await mount();
    save({ renewal: "auto" });
    await sent(1);
    await nth(requests, 0).fail("network down");
    save({ who_made: "collective" });

    act(() => queue().discard({ renewal: "manual" }));
    expect(queue().status).toEqual({ kind: "saving" });

    await sent(2);
    await nth(requests, 1).answer(SAVED("r2"));
    expect(queue().status).toEqual({ kind: "saved" });
    retry();
    expect(requests).toHaveLength(2);
  });

  it("keeps a refused value and its field error until a later save of that key", async () => {
    const { save, requests, sent, queue } = await mount();
    const refused = save({ renewal: "yearly" });
    await sent(1);
    await nth(requests, 0).answer({
      kind: "refused",
      message: "invalid renewal",
      fieldErrors: { renewal: "Input should be 'manual' or 'auto'" },
    });
    await expect(refused).resolves.toMatchObject({ kind: "refused" });
    expect(queue().status).toEqual({ kind: "error", message: "Not saved" });
    expect(queue().fieldErrors).toEqual({ renewal: "Input should be 'manual' or 'auto'" });
    expect(queue().refusal("renewal")).toEqual({ patch: { renewal: "yearly" }, attempt: 1 });

    save({ renewal: "auto" });
    await sent(2);
    await nth(requests, 1).answer(SAVED("r2"));
    expect(queue().fieldErrors).toEqual({});
    expect(queue().refusal("renewal")).toBeNull();
    expect(queue().status).toEqual({ kind: "saved" });
  });

  it("reports a document-level refusal as the status, since no control owns it", async () => {
    const { save, requests, sent, queue } = await mount();
    save({ providers: ["codex"] });
    await sent(1);
    await nth(requests, 0).answer({
      kind: "refused",
      message: "__root__: cannot edit",
      fieldErrors: { __root__: "Edit this value in the file, then reload Settings." },
    });
    expect(queue().status).toEqual({
      kind: "error",
      message: "Edit this value in the file, then reload Settings.",
    });
    // An unnamed change was not refused, only not written.
    expect(queue().refusal("providers")).toBeNull();
  });

  it("shows nothing for a refusal of a value a newer save has replaced", async () => {
    const { save, requests, sent, queue } = await mount();
    save({ renewal: "yearly" });
    save({ renewal: "manual" });
    await sent(1);
    await nth(requests, 0).answer({
      kind: "refused",
      message: "invalid renewal",
      fieldErrors: { renewal: "refused" },
    });
    expect(queue().fieldErrors).toEqual({});
    expect(queue().status).toEqual({ kind: "saving" });

    await sent(2);
    await nth(requests, 1).answer(SAVED("r2"));
    expect(queue().status).toEqual({ kind: "saved" });
  });

  it("stops the queue at a conflict until a reload adopts the file again", async () => {
    const { save, requests, sent, queue, load } = await mount();
    save({ renewal: "auto" });
    const queued = save({ who_made: "collective" });
    await sent(1);
    await nth(requests, 0).answer({ kind: "stale", message: "shop.yaml changed on disk" });

    await expect(queued).resolves.toBeNull();
    await expect(save({ renewal: "manual" })).resolves.toBeNull();
    expect(requests).toHaveLength(1);
    expect(queue().locked).toBe(true);
    expect(queue().status).toEqual({ kind: "conflict", message: "shop.yaml changed on disk" });

    load.mockResolvedValue({ revision: "r9" });
    await act(() => queue().reload());
    expect(queue().loadedVersion).toBe(2);
    expect(queue().locked).toBe(false);
    expect(queue().status).toEqual({ kind: "idle" });
    save({ renewal: "manual" });
    await sent(2);
    expect(requests[1]).toMatchObject({ revision: "r9", changes: { renewal: "manual" } });
  });

  it("reports a queued sibling's Saved past a failure its caller retains itself", async () => {
    const { save, requests, sent, queue } = await mount();
    save({ renewal: "auto" });
    const currency = save({ currency: "EUR" }, { retain: false });
    await sent(1);
    await nth(requests, 0).answer(SAVED("r2"));
    await sent(2);
    await nth(requests, 1).fail("network down");
    await expect(currency).rejects.toThrow("network down");
    expect(queue().status).toEqual({ kind: "saved" });
  });

  it("neither retries nor reports a failure its caller retains itself", async () => {
    const { save, retry, requests, sent, queue } = await mount();
    const currency = save({ currency: "EUR" }, { retain: false });
    await sent(1);
    await nth(requests, 0).fail("network down");
    await expect(currency).rejects.toThrow("network down");
    expect(queue().status).toEqual({ kind: "idle" });
    retry();
    expect(requests).toHaveLength(1);

    save({ renewal: "auto" });
    await sent(2);
    await nth(requests, 1).answer(SAVED("r2"));
    expect(queue().status).toEqual({ kind: "saved" });
  });

  it("writes outside the queue once every save queued before it is answered, at their revision", async () => {
    const { save, requests, sent, queue } = await mount();
    save({ renewal: "auto" });
    const write = vi.fn((revision: string) => Promise.resolve(`wrote over ${revision}`));
    const done = queue().writeOutside(write);
    await sent(1);
    expect(write).not.toHaveBeenCalled();

    await nth(requests, 0).answer(SAVED("r2"));
    await expect(done).resolves.toBe("wrote over r2");
  });
});

describe("useSettingsFile reads", () => {
  it("reloads only after every queued save is answered, starting the form again", async () => {
    const { save, requests, sent, queue, load } = await mount();
    save({ renewal: "auto" });
    await sent(1);
    load.mockResolvedValue({ revision: "r5", name: "edited elsewhere" });
    let reloaded!: Promise<unknown>;
    act(() => {
      reloaded = queue().reload();
    });
    expect(load).toHaveBeenCalledTimes(1);

    await nth(requests, 0).answer(SAVED("r2"));
    await act(() => reloaded);
    expect(load).toHaveBeenCalledTimes(2);
    expect(queue().file).toEqual({ revision: "r5", name: "edited elsewhere" });
    expect(queue().loadedVersion).toBe(2);
    save({ renewal: "manual" });
    await sent(2);
    expect(requests[1]?.revision).toBe("r5");
  });

  it("keeps the file it read on show when a save answers, unless it adopts saved files", async () => {
    const { save, requests, sent, queue } = await mount();
    save({ renewal: "auto" });
    await sent(1);
    await nth(requests, 0).answer({ kind: "saved", file: { revision: "r2", name: "saved" } });
    expect(queue().file).toEqual({ revision: "r1" });
    expect(queue().loadedVersion).toBe(1);
  });

  it("says why the file could not be read, and clears it once a reload reads it", async () => {
    const { queue, load } = await mount();
    load.mockRejectedValue(new Error("settings.yaml: bad key"));
    await act(() => queue().reload());
    expect(queue().loadError).toBe("settings.yaml: bad key");

    load.mockRejectedValue("not an error");
    await act(() => queue().reload());
    expect(queue().loadError).toBe("could not read");

    load.mockResolvedValue({ revision: "r2" });
    await act(() => queue().reload());
    expect(queue().loadError).toBeNull();
    expect(queue().loadedVersion).toBe(2);
  });
});
