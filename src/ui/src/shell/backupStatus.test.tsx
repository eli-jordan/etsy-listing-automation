import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as backupApi from "../api/backup";
import type { BackupStatus } from "../api/backup";
import { backupsOn, backupWarning } from "../test/backup";
import { deferred } from "../test/helpers";
import { useBackupStatus } from "./backupStatus";

/* refresh() is what an action awaits before it reads the status again
   (useRestore's start, Set up's create): it must answer with the status the
   page now draws, never one a newer read has replaced. */

afterEach(() => vi.restoreAllMocks());

const OLD = backupsOn({ warnings: [backupWarning("stale")] });
const NEW = backupsOn();

async function mounted(first: Promise<BackupStatus>) {
  const read = vi.spyOn(backupApi, "getBackupStatus").mockReturnValueOnce(first);
  const hook = renderHook(() => useBackupStatus({ polls: true }));
  await waitFor(() => expect(hook.result.current.view.state).toBe("on"));
  const drawn = () => {
    const { view } = hook.result.current;
    return view.state === "on" ? view.status : null;
  };
  return { read, hook, drawn };
}

describe("refresh", () => {
  it("answers with the newer status when a later read answered first", async () => {
    const slow = deferred<BackupStatus>();
    const { read, hook, drawn } = await mounted(Promise.resolve(OLD));
    read.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(NEW);

    const superseded = hook.result.current.refresh();
    await act(() => hook.result.current.refresh());
    expect(drawn()).toEqual(NEW);

    await act(async () => slow.resolve(OLD));
    await expect(superseded).resolves.toEqual(NEW);
    expect(drawn()).toEqual(NEW);
  });

  it("answers with the status it keeps when the read fails", async () => {
    const { read, hook } = await mounted(Promise.resolve(OLD));
    read.mockRejectedValueOnce(new Error("offline"));
    let answer: BackupStatus | null = null;
    await act(async () => {
      answer = await hook.result.current.refresh();
    });
    expect(answer).toEqual(OLD);
    expect(hook.result.current.view.state).toBe("on");
  });
});
