import { useCallback, useEffect, useRef, useState } from "react";
import type { CustomListing } from "../../../api/customListings";
import {
  getListingMessages,
  type ListingBuyerMessages,
  type MessageKind,
} from "../../../api/listingMessages";
import type { MessageFile } from "../../../api/messageFiles";
import type { ListingDetail } from "../../../types";
import { EMPTY_CUSTOM } from "../perOrder";
import { type Named, type Source, sourceOf, usedBy, withSource } from "./model";
import { useMessageFiles } from "./useMessageFiles";

function failure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The Buyer messages tab's state: the files read from the server and their edits
 * (`useMessageFiles`), and the listing's `custom.messages`, which saves with the listing
 * through its autosave.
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
  const [reads, setReads] = useState(0);
  const reread = useCallback(() => setReads((n) => n + 1), []);
  const files = useMessageFiles("buyer-messages", reread, listing);
  const { replace } = files;

  useEffect(() => {
    getListingMessages(listing).then(
      (read) => {
        setData(read);
        replace(read.files);
      },
      (error: unknown) => setLoadError(failure(error)),
    );
  }, [listing, reads, replace]);

  const defaults = Object.fromEntries(
    (data?.kinds ?? []).map((k) => [k.kind, k.default_ref]),
  ) as Record<MessageKind, string>;
  const source = (kind: MessageKind): Source => sourceOf(named, kind, defaults[kind] ?? "");
  const textOf = (kind: MessageKind): string => {
    const s = source(kind);
    return s.kind === "listing" ? s.text : files.textOf(s.ref);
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
    files.setStatus({ kind: "saved" });
  };

  const editText = (kind: MessageKind, text: string) => {
    const s = source(kind);
    if (s.kind === "file") return files.edit(s.ref, text);
    saveMessages(
      withSource(latest.current.messages ?? {}, kind, { kind: "listing", text }, ""),
      false,
    );
    files.setStatus({ kind: "pending", message: "Saves when you leave the text" });
  };
  const finishText = (kind: MessageKind, text = textOf(kind)) => {
    const s = source(kind);
    if (s.kind === "file") {
      if (files.files[s.ref]) files.commit(s.ref, text);
      return;
    }
    onFlush();
    files.setStatus({ kind: "saved" });
  };
  const pick = (kind: MessageKind, ref: string | null) =>
    setSource(kind, ref === null ? { kind: "listing", text: textOf(kind) } : { kind: "file", ref });
  const newFile = async (kind: MessageKind) => {
    const file = await files.create(kind, textOf(kind));
    if (file) setSource(kind, { kind: "file", ref: file.ref });
    return file !== null;
  };
  const useDefault = (kind: MessageKind) =>
    setSource(kind, { kind: "file", ref: defaults[kind] ?? "" });

  return {
    data,
    loadError,
    files: files.files,
    save: files.status,
    clearSave: () => files.setStatus({ kind: "idle" }),
    defaults,
    source,
    textOf,
    usage,
    editText,
    finishText,
    pick,
    newFile,
    useDefault,
  };
}

export type BuyerMessages = ReturnType<typeof useBuyerMessages>;
