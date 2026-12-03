import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { FileTextIcon } from "@phosphor-icons/react/dist/csr/FileText";
import { PencilSimpleLineIcon } from "@phosphor-icons/react/dist/csr/PencilSimpleLine";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import { useEffect, useRef, useState } from "react";
import { useIsPhone } from "../../../src/phone/usePhone";
import "./buyerMessages.css";

/* A custom listing's Buyer messages tab. Each message the app drafts for this listing's
   orders takes its text from a common-copy file (the shop's defaults, shared with other
   listings) or from text written for this listing alone, as a listing's description does.
   The listing's own question answers are placeholders too, and the preview fills the text
   from the listing's samples. */

export type MessageKind =
  | "photo-request"
  | "proof"
  | "revised-proof"
  | "extra-revised-proof"
  | "extra-revision-price"
  | "reminder"
  | "printing-notice";

export type MessageInfo = { kind: MessageKind; title: string; when: string };

export type CopyFile = {
  ref: string;
  title: string;
  summary: string;
  targets: ("buyer-message" | "description")[];
  body: string;
  /** The shop's seeded text, for Reset to default. */
  defaultBody?: string;
  /** Custom listings whose messages use this file, this one included. */
  usedBy: number;
};

export type Source = { kind: "file"; ref: string } | { kind: "listing"; text: string };

export type Placeholder = { key: string; label: string };

export type SampleOrder = { id: string; label: string; values: Record<string, string> };

export type Start = { selected?: MessageKind; mode?: "preview" | "edit"; picker?: boolean };

export function BuyerMessagesTab({
  messages,
  defaults,
  files: initialFiles,
  sources: initialSources,
  orderPlaceholders,
  questionPlaceholders,
  samples,
  start = {},
}: {
  messages: MessageInfo[];
  /** The shop default file of each message, which a new custom listing starts with. */
  defaults: Record<MessageKind, string>;
  files: CopyFile[];
  sources: Record<MessageKind, Source>;
  orderPlaceholders: Placeholder[];
  /** One per buyer question, named by what the question fills. */
  questionPlaceholders: Placeholder[];
  samples: SampleOrder[];
  start?: Start;
}) {
  const isPhone = useIsPhone();
  const [files, setFiles] = useState<Record<string, CopyFile>>(() =>
    Object.fromEntries(initialFiles.map((file) => [file.ref, file])),
  );
  const [sources, setSources] = useState(initialSources);
  const [selected, setSelected] = useState<MessageKind>(start.selected ?? "proof");
  const [mode, setMode] = useState<"preview" | "edit">(start.mode ?? "preview");
  const [sampleId, setSampleId] = useState(samples[0].id);
  const [save, setSave] = useState<SaveState>("idle");
  const [phoneDetail, setPhoneDetail] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const message = messages.find((m) => m.kind === selected)!;
  const source = sources[selected];
  const file = source.kind === "file" ? files[source.ref] : null;
  const text = source.kind === "file" ? file!.body : source.text;
  const sample = samples.find((s) => s.id === sampleId)!;
  const edited = file?.defaultBody !== undefined && file.body !== file.defaultBody;
  const shared = file !== null && file.usedBy > 1;

  useEffect(() => {
    if (save !== "saving") return;
    const timer = window.setTimeout(() => setSave("saved"), 500);
    return () => window.clearTimeout(timer);
  }, [save]);

  const setSource = (next: Source) => {
    setSources((all) => ({ ...all, [selected]: next }));
    setSave("saved");
  };
  const setText = (body: string) => {
    if (source.kind === "file") setFiles((all) => ({ ...all, [source.ref]: { ...all[source.ref], body } }));
    else setSources((all) => ({ ...all, [selected]: { kind: "listing", text: body } }));
    setSave("unsaved");
  };
  const insert = (key: string) => {
    const el = textarea.current;
    const token = `{${key}}`;
    const startAt = el?.selectionStart ?? text.length;
    const endAt = el?.selectionEnd ?? startAt;
    setText(text.slice(0, startAt) + token + text.slice(endAt));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(startAt + token.length, startAt + token.length);
    });
    setSave("saving");
  };
  const forThisListing = () => {
    setSource({ kind: "listing", text });
    setMode("edit");
  };
  const newFile = () => {
    let n = 2;
    while (files[`common-copy/buyer-message-${selected}-${n}.md`]) n += 1;
    const ref = `common-copy/buyer-message-${selected}-${n}.md`;
    setFiles((all) => ({
      ...all,
      [ref]: { ref, title: `${message.title} ${n}`, summary: "", targets: ["buyer-message"], body: text, usedBy: 1 },
    }));
    setSource({ kind: "file", ref });
    setMode("edit");
  };
  const choose = (kind: MessageKind) => {
    setSelected(kind);
    setSave("idle");
    setPhoneDetail(true);
  };

  const sourceTag = (kind: MessageKind) => {
    const s = sources[kind];
    if (s.kind === "listing") return <span className="tag tag-accent">This listing</span>;
    if (s.ref === defaults[kind]) return <span className="tag tag-neutral">Shop default</span>;
    return <span className="tag tag-neutral">{files[s.ref].title}</span>;
  };

  const list = (
    <ol className="bm-list" aria-label="Buyer messages">
      {messages.map((item, index) => {
        const s = sources[item.kind];
        const itemFile = s.kind === "file" ? files[s.ref] : null;
        const itemEdited = itemFile?.defaultBody !== undefined && itemFile.body !== itemFile.defaultBody;
        const current = !isPhone && item.kind === selected;
        return (
          <li key={item.kind}>
            <button
              type="button"
              className="bm-item"
              aria-current={current || undefined}
              onClick={() => choose(item.kind)}
            >
              <span className="bm-item__step">{index + 1}</span>
              <span className="bm-item__title">
                {item.title}
                {itemEdited && <span className="bm-edited">Edited</span>}
              </span>
              <span className="bm-item__when">{item.when}</span>
              <span className="bm-item__source">{sourceTag(item.kind)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );

  const chips = (
    <div className="bm-chips" role="group" aria-label="Insert a placeholder">
      <span className="bm-chips__label">Order</span>
      {orderPlaceholders.map((p) => (
        <button key={p.key} type="button" className="bm-chip" title={`{${p.key}}`} onClick={() => insert(p.key)}>
          {p.label}
        </button>
      ))}
      <span className="bm-chips__label bm-chips__label--break">This listing's questions</span>
      {questionPlaceholders.map((p) => (
        <button
          key={p.key}
          type="button"
          className="bm-chip bm-chip--question"
          title={`{${p.key}}`}
          onClick={() => insert(p.key)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );

  const preview = (label: string) => (
    <div className="bm-preview">
      <div className="bm-preview__head">
        <span>{label}</span>
        <div className="seg bm-seg" role="radiogroup" aria-label="Sample order">
          {samples.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={s.id === sampleId}
              className={`seg-opt${s.id === sampleId ? " seg-opt--on" : ""}`}
              onClick={() => setSampleId(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <Filled body={text} values={sample.values} />
    </div>
  );

  const detail = (
    <div className="bm-detail">
      {isPhone && (
        <button type="button" className="btn btn-ghost bm-link" onClick={() => setPhoneDetail(false)}>
          <CaretLeftIcon size={14} /> All messages
        </button>
      )}
      <div className="bm-detail__head">
        <div>
          <h3 className="bm-detail__title">
            {message.title} {edited && <span className="bm-edited">Edited</span>}
          </h3>
          <span className="bm-muted">Drafted when {message.when.charAt(0).toLowerCase() + message.when.slice(1)}</span>
        </div>
        <div className="seg bm-seg" role="radiogroup" aria-label="View">
          {(["preview", "edit"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={`seg-opt${mode === m ? " seg-opt--on" : ""}`}
              onClick={() => setMode(m)}
            >
              {m === "preview" ? "Preview" : "Edit"}
            </button>
          ))}
        </div>
      </div>

      <div className="bm-source">
        <span className="bm-source__label">Text from</span>
        <SourcePicker
          files={Object.values(files)}
          source={source}
          defaultRef={defaults[selected]}
          onFile={(ref) => setSource({ kind: "file", ref })}
          onListing={forThisListing}
          onNew={newFile}
          startOpen={start.picker}
        />
      </div>

      {mode === "edit" && shared && (
        <div className="bm-shared" role="note">
          <UsersThreeIcon size={18} />
          <span>
            {file!.usedBy} custom listings use {file!.title}. Editing it changes their messages too.
          </span>
          <button type="button" className="btn btn-secondary" onClick={forThisListing}>
            Edit for this listing only
          </button>
        </div>
      )}

      {mode === "preview" ? (
        preview(`As ${sample.values.buyer_first_name} would read it`)
      ) : (
        <div className="bm-split">
          <div className="bm-editor">
            {chips}
            <textarea
              ref={textarea}
              className="input bm-editor__text"
              aria-label={`${message.title} text`}
              rows={15}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onBlur={() => save === "unsaved" && setSave("saving")}
            />
            <div className="bm-editor__foot">
              {source.kind === "file" ? (
                <>
                  <span className="bm-file">{source.ref}</span>
                  {file!.defaultBody !== undefined && (
                    <button
                      type="button"
                      className="btn btn-ghost bm-link"
                      disabled={!edited}
                      onClick={() => {
                        setText(file!.defaultBody!);
                        setSave("saving");
                      }}
                    >
                      <ArrowCounterClockwiseIcon size={14} /> Reset to default
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span className="bm-file bm-file--plain">Saved with this listing</span>
                  <button
                    type="button"
                    className="btn btn-ghost bm-link"
                    onClick={() => setSource({ kind: "file", ref: defaults[selected] })}
                  >
                    <ArrowCounterClockwiseIcon size={14} /> Use the shop default
                  </button>
                </>
              )}
              <SaveTag state={save} />
            </div>
          </div>
          {preview("Preview")}
        </div>
      )}
    </div>
  );

  if (isPhone) return <div className="bm">{phoneDetail ? detail : list}</div>;
  return (
    <div className="bm bm--split">
      {list}
      {detail}
    </div>
  );
}

/* ── filling ─────────────────────────────────────────────────────────────────── */

/** A line whose placeholder has no value for this order is left out, as the app does. */
export function fill(body: string, values: Record<string, string>) {
  const kept: string[] = [];
  let dropped = 0;
  for (const line of body.split("\n")) {
    const keys = [...line.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]);
    if (keys.some((key) => (values[key] ?? "") === "")) {
      dropped += 1;
      continue;
    }
    if (line.trim() === "" && kept.length > 0 && kept[kept.length - 1].trim() === "") continue;
    kept.push(line);
  }
  return { lines: kept, dropped };
}

function Filled({ body, values }: { body: string; values: Record<string, string> }) {
  const { lines, dropped } = fill(body, values);
  return (
    <>
      <div className="bm-bubble">
        <p className="bm-filled">
          {lines
            .join("\n")
            .split(/(\{[a-z_]+\})/g)
            .map((part, index) => {
              const key = /^\{([a-z_]+)\}$/.exec(part)?.[1];
              if (!key) return part;
              return (
                <mark key={index} className="bm-fill" title={`{${key}}`}>
                  {values[key] ?? part}
                </mark>
              );
            })}
        </p>
      </div>
      {dropped > 0 && (
        <span className="bm-muted">
          {dropped === 1 ? "1 line" : `${dropped} lines`} left out: this order has no value for it.
        </span>
      )}
    </>
  );
}

/* ── saving ──────────────────────────────────────────────────────────────────── */

type SaveState = "idle" | "unsaved" | "saving" | "saved";

function SaveTag({ state }: { state: SaveState }) {
  if (state === "saving")
    return (
      <span className="adm-save adm-save--saving" role="status">
        <CircleNotchIcon size={14} className="adm-spin" /> Saving…
      </span>
    );
  if (state === "saved")
    return (
      <span className="adm-save adm-save--ok" role="status">
        <CheckCircleIcon size={14} /> Saved
      </span>
    );
  if (state === "unsaved")
    return (
      <span className="adm-save adm-save--saving" role="status">
        Saves when you leave the text
      </span>
    );
  return <span role="status" />;
}

/* ── the source picker ───────────────────────────────────────────────────────── */

/** Text written for this listing, or a common-copy file found by search: the listing
 * editor's description source picker, with message files first and a way to make one. */
function SourcePicker({
  files,
  source,
  defaultRef,
  onFile,
  onListing,
  onNew,
  startOpen = false,
}: {
  files: CopyFile[];
  source: Source;
  defaultRef: string;
  onFile: (ref: string) => void;
  onListing: () => void;
  onNew: () => void;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const term = query.trim().toLowerCase();
  const matches = files.filter((f) => [f.title, f.summary, f.ref].some((t) => t.toLowerCase().includes(term)));
  const messageFiles = matches.filter((f) => f.targets.includes("buyer-message"));
  const others = matches.filter((f) => !f.targets.includes("buyer-message"));
  const current = source.kind === "file" ? files.find((f) => f.ref === source.ref)! : null;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery("");
    trigger.current?.focus();
  };
  const option = (f: CopyFile) => (
    <button
      key={f.ref}
      type="button"
      role="option"
      aria-selected={source.kind === "file" && f.ref === source.ref}
      className="bm-opt"
      onClick={() => {
        onFile(f.ref);
        close();
      }}
    >
      <span className="bm-opt__top">
        <strong>{f.title}</strong>
        {f.ref === defaultRef && <span className="tag tag-neutral">Shop default</span>}
        <span className="bm-opt__used">{usedBy(f)}</span>
        {source.kind === "file" && f.ref === source.ref && <CheckIcon size={14} />}
      </span>
      {f.summary && <span className="bm-opt__summary">{f.summary}</span>}
      <span className="description-source-picker__path">{f.ref}</span>
    </button>
  );

  return (
    <div className="description-source-picker bm-picker" ref={root}>
      <button
        ref={trigger}
        className="input description-source-picker__trigger"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
      >
        {current ? <FileTextIcon size={16} /> : <PencilSimpleLineIcon size={16} />}
        <span className="bm-picker__label">
          {current ? (
            <>
              <strong>{current.title}</strong>{" "}
              <span className="bm-picker__meta">
                {current.ref} · {usedBy(current)}
              </span>
            </>
          ) : (
            <>
              <strong>Written for this listing</strong>{" "}
              <span className="bm-picker__meta">Saved with this listing only</span>
            </>
          )}
        </span>
        <span aria-hidden="true" className="description-source-picker__chevron" />
      </button>
      {open && (
        <div className="description-source-picker__menu">
          <input
            className="input"
            type="search"
            autoFocus
            aria-label="Search common copy"
            placeholder="Search common copy…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
              if (event.key === "Enter" && matches.length === 1) {
                event.preventDefault();
                onFile(matches[0].ref);
                close();
              }
            }}
          />
          <div role="listbox" aria-label="Message text sources">
            {term === "" && (
              <button
                type="button"
                role="option"
                aria-selected={source.kind === "listing"}
                className="bm-opt"
                onClick={() => {
                  onListing();
                  close();
                }}
              >
                <span className="bm-opt__top">
                  <strong>Written for this listing</strong>
                  {source.kind === "listing" && <CheckIcon size={14} />}
                </span>
                <span className="bm-opt__summary">
                  Starts from the current text. Other listings keep theirs.
                </span>
              </button>
            )}
            {messageFiles.length > 0 && <span className="bm-group">Common copy: buyer messages</span>}
            {messageFiles.map(option)}
            {others.length > 0 && <span className="bm-group">Common copy: description snippets</span>}
            {others.map(option)}
            {matches.length === 0 && <p>No matching common copy</p>}
          </div>
          <button
            type="button"
            className="bm-new"
            onClick={() => {
              onNew();
              close();
            }}
          >
            <PlusIcon size={14} /> New common-copy file from this text
          </button>
        </div>
      )}
    </div>
  );
}

function usedBy(file: CopyFile) {
  if (!file.targets.includes("buyer-message")) return "Not a message yet";
  if (file.usedBy === 0) return "Not used yet";
  return file.usedBy === 1 ? "Only this listing" : `${file.usedBy} listings`;
}
