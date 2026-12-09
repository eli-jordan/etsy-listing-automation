import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CustomQuestion } from "../../../api/customListings";
import type { SampleDraft } from "../../../api/samples";
import { QuestionTypeIcon } from "./QuestionsEditor";
import { errorMessage } from "../../../errors";
import { DROP, ERROR, FIELD, HELP, HELP_TEXT, OVER } from "./ui";

/**
 * **Add sample** and **Edit inputs** (interactions, *Samples*): one field per current buyer
 * question, as a buyer would answer it. Save sample stays disabled until every required
 * question has its answer. `photoUrl` is the sample's saved photo, kept unless replaced.
 */
export function SampleForm({
  questions,
  textLimit,
  initial,
  photoUrl,
  onSave,
  onCancel,
  inSheet = false,
}: {
  questions: CustomQuestion[];
  /** Etsy's limit for a text answer when its question sets none. */
  textLimit: number;
  initial: SampleDraft;
  photoUrl: string | null;
  onSave: (draft: SampleDraft) => Promise<void>;
  onCancel: () => void;
  /** In a phone's sheet, which is the dialog itself. */
  inSheet?: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const preview = usePreview(draft.photo) ?? photoUrl;
  const answered = (q: CustomQuestion) =>
    q.type === "photo" ? preview !== null : Boolean(draft.answers[q.id]?.trim());
  const missing = questions.filter((q) => q.required && !answered(q)).length;
  const answer = (id: string, value: string) =>
    setDraft({ ...draft, answers: { ...draft.answers, [id]: value } });

  const save = async () => {
    setSaving(true);
    setError(null);
    const asked = new Set(questions.filter((q) => q.type !== "photo").map((q) => q.id));
    const answers = Object.fromEntries(
      Object.entries(draft.answers).filter(([id, value]) => asked.has(id) && value.trim()),
    );
    try {
      await onSave({ ...draft, answers });
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-3"
      role={inSheet ? undefined : "dialog"}
      aria-label={inSheet ? undefined : formTitle(initial)}
    >
      <div className="[&_h3]:[margin:0_0_2px] [&_h3]:text-[18px]">
        <h3>{questions.length ? "Answer the buyer questions" : "Add sample"}</h3>
        <span className={HELP}>
          This sample is a pretend order. It answers each question the way a buyer would.
        </span>
      </div>
      <div className={FIELD}>
        <label htmlFor="ls-sample-name">Sample name</label>
        <input
          id="ls-sample-name"
          className="input"
          value={draft.label}
          onChange={(e) => setDraft({ ...draft, label: e.target.value })}
        />
      </div>
      {questions.map((q, i) => (
        <div
          key={q.id}
          className={`${FIELD} [&>label]:flex [&>label]:items-center [&>label]:gap-[6px]`}
        >
          <label htmlFor={`ls-a-${q.id}`}>
            <span className="inline-grid h-[22px] w-[22px] place-items-center rounded-[4px] bg-neutral-200 text-[13px]">
              <QuestionTypeIcon type={q.type} />
            </span>
            {i + 1}. {q.label}
            {!q.required && (
              <span className={`${HELP_TEXT} ml-[4px] inline font-normal`}>Optional</span>
            )}
          </label>
          <AnswerField
            question={q}
            textLimit={textLimit}
            draft={draft}
            preview={preview}
            onAnswer={answer}
            onPhoto={(photo) => setDraft({ ...draft, photo })}
          />
        </div>
      ))}
      <div className="flex items-center gap-3 [&_.btn]:whitespace-nowrap">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={missing > 0 || saving}
          onClick={() => void save()}
        >
          Save sample
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
        {missing > 0 && (
          <span className={HELP}>
            Answer the required {missing === 1 ? "question" : "questions"} first
          </span>
        )}
      </div>
      {error && (
        <p className={ERROR} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function AnswerField({
  question: q,
  textLimit,
  draft,
  preview,
  onAnswer,
  onPhoto,
}: {
  question: CustomQuestion;
  textLimit: number;
  draft: SampleDraft;
  preview: string | null;
  onAnswer: (id: string, value: string) => void;
  onPhoto: (photo: File) => void;
}) {
  const id = `ls-a-${q.id}`;
  if (q.type === "photo")
    return <PhotoField id={id} question={q.label} preview={preview} onPick={onPhoto} />;
  if (q.type === "text")
    return (
      <input
        id={id}
        className="input"
        maxLength={q.max_length ?? textLimit}
        value={draft.answers[q.id] ?? ""}
        placeholder={q.required ? "" : "Leave blank to test no answer"}
        onChange={(e) => onAnswer(q.id, e.target.value)}
      />
    );
  return (
    <select
      id={id}
      className="input"
      value={draft.answers[q.id] ?? ""}
      onChange={(e) => onAnswer(q.id, e.target.value)}
    >
      <option value="">Choose…</option>
      {q.options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  );
}

const PHOTO =
  "flex items-center gap-2 [&_img]:h-[64px] [&_img]:w-[64px] [&_img]:rounded-sm [&_img]:object-cover";
const FORM_DROP = `${DROP} p-3`;

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

function PhotoField({
  id,
  question,
  preview,
  onPick,
}: {
  id: string;
  question: string;
  preview: string | null;
  onPick: (photo: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // A photo dropped on the empty field or on the chosen one, as a click-to-upload would pick.
  const dropTarget = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      const file = e.dataTransfer.files[0];
      if (file && PHOTO_TYPES.includes(file.type)) onPick(file);
    },
  };
  return (
    <>
      <input
        ref={input}
        id={id}
        type="file"
        hidden
        accept={PHOTO_TYPES.join(",")}
        aria-label={`Photo for ${question}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
          e.target.value = "";
        }}
      />
      {preview ? (
        <span className={over ? `${PHOTO} ${OVER}` : PHOTO} {...dropTarget}>
          <img src={preview} alt="Sample photo" />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => input.current?.click()}
          >
            Replace
          </button>
        </span>
      ) : (
        <button
          type="button"
          className={over ? `${FORM_DROP} ${OVER}` : FORM_DROP}
          onClick={() => input.current?.click()}
          {...dropTarget}
        >
          <UploadSimpleIcon aria-hidden="true" />
          <strong>Drop a photo here or click to upload</strong>
          <span>JPG or PNG, like a buyer&apos;s phone photo</span>
        </button>
      )}
    </>
  );
}

/** An object URL for a picked file, revoked when it changes. */
function usePreview(file: File | null): string | null {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return url;
}

function formTitle(draft: SampleDraft): string {
  return draft.id === null ? "Add sample" : "Edit sample";
}
