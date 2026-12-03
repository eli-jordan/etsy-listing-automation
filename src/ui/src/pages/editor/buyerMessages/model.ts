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

export const BUYER_MESSAGE_TARGET = "buyer-message";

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

export function isMessageFile(file: MessageFile): boolean {
  return file.targets.includes(BUYER_MESSAGE_TARGET);
}

export function isEdited(file: MessageFile | undefined, body: string): boolean {
  return file?.default_body != null && body !== file.default_body;
}

/** Custom listings whose messages use `file`, this one included when it does. */
export function usedBy(file: MessageFile, usedHere: boolean): number {
  return file.used_by_others + (usedHere ? 1 : 0);
}

export function usedByText(file: MessageFile, count: number): string {
  if (!isMessageFile(file)) return "Not a message yet";
  if (count === 0) return "Not used yet";
  return count === 1 ? "Only this listing" : `${count} listings`;
}

/** The picker's options: message files first, then description snippets. */
export function pickerItems(
  files: MessageFile[],
  defaultRef: string,
  usage: (file: MessageFile) => number,
): CopyItem[] {
  const item = (file: MessageFile, group: string): CopyItem => ({
    ref: file.ref,
    title: file.title,
    summary: file.summary,
    group,
    note: usedByText(file, usage(file)),
    ...(file.ref === defaultRef ? { tag: "Shop default" } : {}),
  });
  return [
    ...files.filter(isMessageFile).map((f) => item(f, "Common copy: buyer messages")),
    ...files
      .filter((f) => !isMessageFile(f))
      .map((f) => item(f, "Common copy: description snippets")),
  ];
}

/** `record` without `key`. */
export function without<T extends object>(record: T, key: string): T {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)) as T;
}
