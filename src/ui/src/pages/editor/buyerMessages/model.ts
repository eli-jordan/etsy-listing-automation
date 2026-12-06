import type { RefObject } from "react";
import type { MessageFile, MessageKind, MessageSource } from "../../../api/listingMessages";
import type { CopyItem } from "../CommonCopyPicker";

/** Where one message takes its text from: a file (the shop default when the listing names
 * none) or text written for this listing. */
export type Source = { kind: "file"; ref: string } | { kind: "listing"; text: string };

export type Named = Partial<Record<MessageKind, MessageSource>>;

export const WHEN: Record<MessageKind, string> = {
  "photo-request": "The photo check fails",
  proof: "You send the first proof",
  "revised-proof": "You send a revision",
  "extra-revised-proof": "The first revision past the free ones",
  "extra-revision-price": "The buyer asks for another change after that",
  reminder: "The reply time passes with no reply",
  "printing-notice": "The print-anyway time passes and the proof prints",
};

export function sourceOf(named: Named, kind: MessageKind, defaultRef: string): Source {
  const source = named[kind];
  if (source?.text != null) return { kind: "listing", text: source.text };
  return { kind: "file", ref: source?.ref ?? defaultRef };
}

/** `named` with `kind` set to `source`; the shop default file is left unnamed, so the
 * message keeps following the shop's choice. */
export function withSource(
  named: Named,
  kind: MessageKind,
  source: Source,
  defaultRef: string,
): Named {
  const rest = without(named, kind);
  if (source.kind === "listing") return { ...rest, [kind]: { text: source.text } };
  if (source.ref === defaultRef) return rest;
  return { ...rest, [kind]: { ref: source.ref } };
}

/** A shop default file: read-only here, since the seller edits it in the workspace. */
export function isShopDefault(file: MessageFile | undefined): boolean {
  return file?.default_body != null;
}

export function isEdited(file: MessageFile | undefined, body: string): boolean {
  return file?.default_body != null && body !== file.default_body;
}

/** Custom listings whose messages use `file`, this one included when it does. */
export function usedBy(file: MessageFile, usedHere: boolean): number {
  return file.used_by_others + (usedHere ? 1 : 0);
}

/** The picker's options: the files written for `kind` (their targets name it), and the
 * file the message uses now if it isn't one of them. */
type PickableFile<K> = Pick<MessageFile, "ref" | "title" | "summary"> & { kinds: readonly K[] };

export function pickerItems<K extends string = MessageKind>(
  files: PickableFile<K>[],
  kind: K,
  current: string | null,
  defaultRef: string,
  group = "Common copy: buyer messages",
): CopyItem[] {
  return files
    .filter((file) => file.kinds.includes(kind) || file.ref === current)
    .map((file) => ({
      ref: file.ref,
      title: file.title,
      summary: file.summary,
      group,
      ...(file.ref === defaultRef ? { tag: "Shop default" } : {}),
    }));
}

/** `record` without `key`. */
export function without<T extends object>(record: T, key: string): T {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)) as T;
}

/** Puts `token` where the caret is (or over the selection) and keeps the caret after it. */
export function insertAtCaret(
  textarea: RefObject<HTMLTextAreaElement | null>,
  text: string,
  token: string,
  onText: (next: string) => void,
) {
  const el = textarea.current;
  const start = el?.selectionStart ?? text.length;
  const end = el?.selectionEnd ?? start;
  onText(text.slice(0, start) + token + text.slice(end));
  requestAnimationFrame(() => {
    el?.focus();
    el?.setSelectionRange(start + token.length, start + token.length);
  });
}
