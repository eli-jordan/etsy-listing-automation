import { useCallback, useEffect, useRef, useState } from "react";
import type { CustomListing } from "../../../api/customListings";
import {
  addMessageTarget,
  createMessageFile,
  getListingMessages,
  type ListingBuyerMessages,
  type MessageFile,
  MessageFileError,
  type MessageKind,
  resetMessageFile,
  saveMessageFile,
} from "../../../api/listingMessages";
import type { ListingDetail } from "../../../types";
import { EMPTY_CUSTOM } from "../perOrder";
import {
  isMessageFile,
  type Named,
  type Source,
  sourceOf,
  usedBy,
  withSource,
  without,
} from "./model";

export type SaveState =
  | { kind: "idle" }
  | { kind: "unsaved" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; message: string };

const IDLE: SaveState = { kind: "idle" };

function byRef(files: MessageFile[]): Record<string, MessageFile> {
  return Object.fromEntries(files.map((file) => [file.ref, file]));
}

function failure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The Buyer messages tab's state: the files read from the server, unsaved edits to them, and
 * the listing's `custom.messages`, which saves with the listing through its autosave. File
 * edits save on their own, revision-checked; a stale one overwrites nothing and reloads.
 */
export function useBuyerMessages({
  detail,
  onUpdate,
  onFlush,
}: {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
}) {
  const listing = detail.name;
  const custom = detail.custom ?? EMPTY_CUSTOM;
  const named: Named = custom.messages ?? {};
  // The latest block, not this render's: a file write answers after the seller may have typed.
  const latest = useRef<CustomListing>(custom);
  useEffect(() => {
    latest.current = custom;
  }, [custom]);

  const [data, setData] = useState<ListingBuyerMessages | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, MessageFile>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [save, setSave] = useState<SaveState>(IDLE);

  const reload = useCallback(
    () =>
      getListingMessages(listing).then(
        (read) => {
          setData(read);
          setFiles(byRef(read.files));
          setDrafts({});
        },
        (error: unknown) => setLoadError(failure(error)),
      ),
    [listing],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const defaults = Object.fromEntries(
    (data?.kinds ?? []).map((k) => [k.kind, k.default_ref]),
  ) as Record<MessageKind, string>;
  const source = (kind: MessageKind): Source => sourceOf(named, kind, defaults[kind] ?? "");
  const textOf = (kind: MessageKind): string => {
    const s = source(kind);
    return s.kind === "listing" ? s.text : (drafts[s.ref] ?? files[s.ref]?.body ?? "");
  };
  const usesHere = (ref: string) =>
    (data?.kinds ?? []).some((k) => {
      const s = source(k.kind);
      return s.kind === "file" && s.ref === ref;
    });
  const usage = (file: MessageFile) => usedBy(file, usesHere(file.ref));

  const saveMessages = (messages: Named, flush = true) => {
    onUpdate({ custom: { ...latest.current, messages } });
    if (flush) onFlush();
  };
  const setSource = (kind: MessageKind, next: Source) => {
    saveMessages(withSource(latest.current.messages ?? {}, kind, next, defaults[kind] ?? ""));
    setSave({ kind: "saved" });
  };
  const adopt = (file: MessageFile) => {
    setFiles((all) => ({ ...all, [file.ref]: file }));
    setDrafts((all) => without(all, file.ref));
  };
  const write = async (request: Promise<MessageFile>): Promise<MessageFile | null> => {
    setSave({ kind: "saving" });
    try {
      const file = await request;
      adopt(file);
      setSave({ kind: "saved" });
      return file;
    } catch (error) {
      setSave({ kind: "error", message: failure(error) });
      if (error instanceof MessageFileError && error.stale) await reload();
      return null;
    }
  };

  const editText = (kind: MessageKind, text: string) => {
    const s = source(kind);
    if (s.kind === "listing")
      saveMessages(
        withSource(latest.current.messages ?? {}, kind, { kind: "listing", text }, ""),
        false,
      );
    else setDrafts((all) => ({ ...all, [s.ref]: text }));
    setSave({ kind: "unsaved" });
  };
  const finishText = (kind: MessageKind, text = textOf(kind)) => {
    const s = source(kind);
    if (s.kind === "listing") {
      onFlush();
      setSave({ kind: "saved" });
      return;
    }
    const file = files[s.ref];
    if (file && text !== file.body) void write(saveMessageFile(listing, file, text));
  };
  const pick = async (kind: MessageKind, ref: string | null) => {
    if (ref === null) return setSource(kind, { kind: "listing", text: textOf(kind) });
    const file = files[ref];
    if (file && !isMessageFile(file) && !(await write(addMessageTarget(listing, file)))) return;
    setSource(kind, { kind: "file", ref });
  };
  const newFile = async (kind: MessageKind) => {
    const file = await write(createMessageFile(listing, kind, textOf(kind)));
    if (file) setSource(kind, { kind: "file", ref: file.ref });
    return file !== null;
  };
  const reset = (ref: string) => {
    const file = files[ref];
    if (file) void write(resetMessageFile(listing, file));
  };
  const useDefault = (kind: MessageKind) =>
    setSource(kind, { kind: "file", ref: defaults[kind] ?? "" });

  return {
    data,
    loadError,
    files,
    save,
    clearSave: () => setSave(IDLE),
    defaults,
    source,
    textOf,
    usage,
    editText,
    finishText,
    pick,
    newFile,
    reset,
    useDefault,
  };
}

export type BuyerMessages = ReturnType<typeof useBuyerMessages>;
