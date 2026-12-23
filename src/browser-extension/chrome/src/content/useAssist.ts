// What the reply-box assist does on an Etsy conversation, apart from how it looks. It never
// sends: the seller presses Etsy's Send, and the next capture reports what went out (only a
// message approved in the app is sent for the seller, by content/outbox.ts). The
// service worker keeps the send flow (background/send-flow.ts); this reports each step and
// holds only what the view shows.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ExtensionOrder } from "../api";
import { insertProof, readThread, receiptOnPage, route, threadLoaded, undoInsert, watchThread } from "../etsy/page";
import { ask, type Replies } from "../messages";

export type Files = { name: string; dataUrl: string }[];
export type Inserted = { names: string[]; lines: number };

export function toFile({ name, dataUrl }: { name: string; dataUrl: string }): File {
  const [head = "", base64 = ""] = dataUrl.split(",");
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: /data:([^;]+)/.exec(head)?.[1] ?? "image/png" });
}

export function useAssist(receipt: number) {
  const [shown, setShown] = useState<Replies["order"] | null>(null);
  const [inserted, setInserted] = useState<Inserted | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetched, setFetched] = useState<{ key: string; files: Files }>({ key: "", files: [] });

  /** The thread's messages when the page opened: a send is a message that came after. */
  const onOpen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => setShown(await ask({ type: "order", receipt })), [receipt]);

  const settle = useCallback(async (result: Replies["captured"]) => {
    if (!result.ok) setError(result.error);
    else if (result.report.sent.some((s) => s.kind && !onOpen.current?.has(s.id))) {
      // Only the inserted message, sent since the page opened. The worker also reports older
      // seller messages a capture hadn't seen (no kind): those were never this send.
      setInserted(null);
      setSentAt(Date.now());
    }
    await load();
    return result.ok;
  }, [load]);

  const read = useCallback(() => {
    const messages = readThread(document, new Date());
    if (messages) onOpen.current ??= new Set(messages.map((m) => m.id));
    return messages ?? [];
  }, []);

  const capture = useCallback(async () => {
    const page = route(new URL(location.href));
    const conversation = page?.page === "conversation" ? page.conversationId : null;
    return settle(await ask({ type: "captured", receipt, messages: read(), conversation }));
  }, [receipt, settle, read]);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    void threadLoaded(document).then(() => {
      if (!active) return;
      stop = watchThread(document, () => void capture());
      void capture();
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [capture]);

  // Etsy's page can't load the app's http://localhost images, so they come as data URLs.
  const attachments = shown?.ok ? shown.order.attachments.map((a) => a.url).join(" ") : "";
  const files = fetched.key === attachments ? fetched.files : [];
  useEffect(() => {
    if (!attachments) return;
    void ask({ type: "attachments", receipt }).then((reply) => {
      if (reply.ok) setFetched({ key: attachments, files: reply.files });
      else setError(reply.error);
    });
  }, [receipt, attachments]);

  async function insert(order: ExtensionOrder) {
    setBusy(true);
    setError(null);
    setSentAt(null);
    // The service worker holds back a reload and captures the thread first, so the seller
    // messages already there go on record as history, not as this send.
    const messages = read();
    if (!(await settle(await ask({ type: "insertStarted", receipt, messages })))) return setBusy(false);
    const kind = order.message?.kind ?? null;
    const text = order.message?.text ?? "";
    const where = location.pathname;
    const stillHere = () => location.pathname === where && receiptOnPage(document) === receipt;
    const result = await insertProof(document, { files: files.map(toFile), text }, { stillHere });
    await ask({ type: "insertEnded", receipt, kind, ok: result.ok });
    if (result.ok) setInserted({ names: files.map((f) => f.name), lines: text.split("\n").length });
    else setError(result.error);
    setBusy(false);
  }

  function undo() {
    if (inserted) undoInsert(document, inserted.names);
    setInserted(null);
    void ask({ type: "undone", receipt }); // what the seller sends next is their own message
  }

  const openApp = (path?: string) => void ask(path ? { type: "openApp", path } : { type: "openApp" });

  return {
    shown,
    files,
    inserted,
    sentAt,
    busy,
    error,
    reload: load,
    capture,
    insert,
    undo,
    openApp,
    dismissError: () => setError(null),
    dismissSent: () => setSentAt(null),
  };
}

export type AssistState = ReturnType<typeof useAssist>;
