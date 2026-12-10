import { describe, expect, it } from "vitest";
import { connectRepository, createRepository, setUpBackup, startRestore } from "./backup";
import { fakeApi, refusal } from "../test/api";

/* Each write answers `started` or a refusal (`api/refusal.ts`), told by the status: a 412 is
   stale, a 409 or 422 refused with the answers it names. */

const ANSWERS = {
  revision: "s1",
  repository: "D:/backups",
  destinations: [],
  interval_hours: 12 as const,
  password: "a-long-enough-passphrase",
};
const NEW = { revision: "s1", repository: "D:/backups", password: null };

/** Every request answered with `body` at `status`. */
function answer(status: number, body: object) {
  return fakeApi().otherwise(() => Response.json(body, { status }));
}

describe("set-up, create and connect", () => {
  const writes = [
    () => setUpBackup(ANSWERS),
    () => createRepository(NEW),
    () => connectRepository({ ...NEW, source: "E:/copy" }),
  ];

  it.each([
    ["stale (412)", 412, { detail: "changed" }, { kind: "stale", message: "changed" }],
    [
      "conflict (409)",
      409,
      { detail: "Holds files." },
      { kind: "refused", message: "Holds files.", fieldErrors: {} },
    ],
    [
      "invalid (422)",
      422,
      { detail: "Refused", field_errors: { password: "Too short" } },
      { kind: "refused", message: "Refused", fieldErrors: { password: "Too short" } },
    ],
  ])("read a %s refusal by its status", async (_name, status, body, outcome) => {
    const { taken } = answer(status, body);
    for (const write of writes) expect(await write()).toEqual(outcome);
    expect(taken.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /api/backup/setup",
      "POST /api/backup/repository",
      "POST /api/backup/connect",
    ]);
  });

  it("carry the destination a refused Create names to connect instead", async () => {
    answer(409, { detail: "Holds a copy.", connect_from: "E:/copy" });
    expect(await createRepository(NEW)).toEqual({
      kind: "refused",
      message: "Holds a copy.",
      fieldErrors: {},
      connectFrom: "E:/copy",
    });
  });

  it("carry the destination set-up connected instead of creating", async () => {
    const status = { enabled: true, destinations: [], warnings: [], password_min_length: 12 };
    const connected = { destination: "E:/iCloud/backups", snapshots: 12 };
    answer(202, { ...status, connected });
    expect(await setUpBackup(ANSWERS)).toEqual({
      kind: "started",
      status: { ...status, connected },
      connected,
    });
  });

  it("throw on an answer that is no refusal", async () => {
    fakeApi().otherwise(() => refusal(500, "boom"));
    await expect(setUpBackup(ANSWERS)).rejects.toThrow("boom");
  });
});

describe("startRestore", () => {
  it("reads the domain's refused target as a refusal", async () => {
    const { taken } = answer(409, {
      detail: "That's your live workspace. Choose a new, empty folder.",
    });
    expect(await startRestore("latest", "C:/live")).toEqual({
      kind: "refused",
      message: "That's your live workspace. Choose a new, empty folder.",
      fieldErrors: {},
    });
    expect(taken[0]).toMatchObject({ body: { snapshot: "latest", target: "C:/live" } });
  });
});
