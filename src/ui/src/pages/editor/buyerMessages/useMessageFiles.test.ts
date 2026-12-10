import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../api/client";
import * as api from "../../../api/messageFiles";
import type { MessageFile } from "../../../api/messageFiles";
import { useMessageFiles } from "./useMessageFiles";

const REF = "common-copy/buyer_messages/proof.md";

function file(body: string, revision: string): MessageFile {
  return {
    ref: REF,
    title: "Proof",
    summary: null,
    targets: [],
    kinds: ["proof"],
    body,
    revision,
    default_body: null,
    edited: false,
    used_by_others: 0,
  };
}

function opened(onStale = vi.fn()) {
  const hook = renderHook(() => useMessageFiles("buyer-messages", onStale, "tee"));
  act(() => hook.result.current.replace([file("Hi", "r1")]));
  return hook;
}

afterEach(() => vi.restoreAllMocks());

describe("useMessageFiles", () => {
  it("shows an edit at once and writes it over the revision read when the text is left", async () => {
    const save = vi
      .spyOn(api, "saveMessageFile")
      .mockImplementation(async (_family, _file, body) => file(body, "r2"));
    const { result } = opened();

    act(() => result.current.edit(REF, "Hello"));
    expect(result.current.textOf(REF)).toBe("Hello");
    expect(result.current.status).toEqual({
      kind: "pending",
      message: "Saves when you leave the text",
    });
    act(() => result.current.commit(REF));

    await waitFor(() => expect(result.current.status).toEqual({ kind: "saved" }));
    expect(save).toHaveBeenCalledWith(
      "buyer-messages",
      expect.objectContaining({ revision: "r1" }),
      "Hello",
      "tee",
    );
    expect(result.current.files[REF]?.revision).toBe("r2");
  });

  it("sends nothing for a text that already reads that", () => {
    const save = vi.spyOn(api, "saveMessageFile");
    const { result } = opened();
    act(() => result.current.commit(REF, "Hi"));
    expect(save).not.toHaveBeenCalled();
  });

  it("holds a refused edit and sends it again with the next", async () => {
    const save = vi
      .spyOn(api, "saveMessageFile")
      .mockRejectedValueOnce(new Error("no order fills {oops}"))
      .mockImplementation(async (_family, _file, body) => file(body, "r2"));
    const { result } = opened();

    act(() => result.current.commit(REF, "Hi {oops}"));
    await waitFor(() =>
      expect(result.current.status).toEqual({ kind: "error", message: "no order fills {oops}" }),
    );
    act(() => result.current.commit(REF, "Hi there"));

    await waitFor(() => expect(result.current.status).toEqual({ kind: "saved" }));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[2]).toBe("Hi there");
  });

  it("drops what is held on a stale write, and asks for the files again", async () => {
    vi.spyOn(api, "saveMessageFile").mockRejectedValue(
      new ApiError(412, "proof.md changed on disk, nothing overwritten"),
    );
    const onStale = vi.fn();
    const { result } = opened(onStale);

    act(() => result.current.commit(REF, "Mine"));

    await waitFor(() => expect(onStale).toHaveBeenCalledOnce());
    expect(result.current.status).toMatchObject({ kind: "error" });
  });

  it("creates a file only once the write out has landed", async () => {
    let land: (written: MessageFile) => void = () => {};
    vi.spyOn(api, "saveMessageFile").mockReturnValue(
      new Promise((resolve) => {
        land = resolve;
      }),
    );
    const create = vi
      .spyOn(api, "createMessageFile")
      .mockResolvedValue({ ...file("New", "n1"), ref: "common-copy/buyer_messages/proof-2.md" });
    const { result } = opened();

    act(() => result.current.commit(REF, "Edited"));
    let made: Promise<MessageFile | null> = Promise.resolve(null);
    act(() => {
      made = result.current.create("proof", "New");
    });
    expect(create).not.toHaveBeenCalled();
    await act(async () => land(file("Edited", "r2")));

    expect((await made)?.ref).toBe("common-copy/buyer_messages/proof-2.md");
    expect(create).toHaveBeenCalledWith("buyer-messages", "proof", "New", "tee");
  });
});
