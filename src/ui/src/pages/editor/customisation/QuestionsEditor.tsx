import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { type ReactNode, useState } from "react";
import type { CustomQuestion, QuestionType } from "../../../api/customListings";
import { FIELD, HELP, LABEL, LINK, VAR } from "./ui";

/** Etsy's limits (interactions, *Inputs*), as `listing_validation.py` checks them. */
export const MAX_QUESTIONS = 5;
const VARIABLE = /^[a-z][a-z0-9_]*$/;

const TYPES: QuestionType[] = ["photo", "text", "choice"];
const TYPE_LABEL: Record<QuestionType, string> = {
  photo: "Photo upload",
  text: "Text",
  choice: "Choice",
};
const TYPE_ICON: Record<QuestionType, ReactNode> = {
  photo: <UploadSimpleIcon aria-hidden="true" />,
  text: <TextTIcon aria-hidden="true" />,
  choice: <ListBulletsIcon aria-hidden="true" />,
};

/** A question type's icon, as the question list shows it. */
export function QuestionTypeIcon({ type }: { type: QuestionType }) {
  return TYPE_ICON[type];
}

/** An id no question has had: samples keep their answers by question id, so a deleted
 * question's id given to a new one would hand it the old answers. */
/** A text answer's limit when the question sets none: deploy sends Etsy this one. */

function freeId(questions: CustomQuestion[]): string {
  const taken = new Set(questions.map((q) => q.id));
  let n = Date.now();
  while (taken.has(`q${n.toString(36)}`)) n += 1;
  return `q${n.toString(36)}`;
}

/** The buyer's Etsy personalization questions, in order, with the add and edit form. */
export function QuestionsEditor({
  questions,
  textLimit,
  onChange,
}: {
  questions: CustomQuestion[];
  /** Etsy's limit for a text answer when its question sets none. */
  textLimit: number;
  onChange: (next: CustomQuestion[]) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const hasPhoto = questions.some((q) => q.type === "photo");
  const others = (id: string) => questions.filter((q) => q.id !== id);

  function save(question: CustomQuestion) {
    const exists = questions.some((q) => q.id === question.id);
    onChange(
      exists
        ? questions.map((q) => (q.id === question.id ? question : q))
        : [...questions, question],
    );
    setEditing(null);
  }

  const form = (question: CustomQuestion) => (
    <QuestionForm
      question={question}
      others={others(question.id)}
      textLimit={textLimit}
      onSave={save}
      onCancel={() => setEditing(null)}
    />
  );

  return (
    <div>
      <ol className="m-0 flex list-none flex-col gap-[6px] p-0">
        {questions.map((q, i) =>
          editing === q.id ? (
            <li key={q.id}>{form(q)}</li>
          ) : (
            <li
              key={q.id}
              className="grid grid-cols-[18px_30px_minmax(0,1fr)_32px] items-center gap-[8px] rounded-md border border-divider bg-neutral-100 [padding:8px_6px_8px_10px]"
            >
              <span className="text-[12px] text-ink-55 tabular-nums">{i + 1}</span>
              <span className="grid h-[30px] w-[30px] place-items-center rounded-sm bg-neutral-200 text-[16px]">
                {TYPE_ICON[q.type]}
              </span>
              <button
                type="button"
                className="group flex min-w-0 cursor-pointer flex-col items-start gap-[2px] [border:0] [background:none] p-0 text-left [font:inherit] text-inherit"
                onClick={() => setEditing(q.id)}
              >
                <span className="text-[14px] font-medium group-hover:underline">{q.label}</span>
                <span className="text-[12px] text-ink-60">
                  {TYPE_LABEL[q.type]}
                  {q.max_length ? ` · up to ${q.max_length}` : ""} ·{" "}
                  {q.required ? "Required" : "Optional"} · fills{" "}
                  <code className={VAR}>{`{${q.fills}}`}</code>
                </span>
              </button>
              <button
                type="button"
                className="grid cursor-pointer place-items-center rounded-sm [border:0] [background:none] p-[6px] text-[16px] text-ink-55 hover:[background:var(--color-neutral-200)] hover:text-text"
                aria-label={`Remove question ${i + 1}`}
                onClick={() => onChange(questions.filter((x) => x.id !== q.id))}
              >
                <TrashIcon aria-hidden="true" />
              </button>
            </li>
          ),
        )}
        {editing === "new" && (
          <li>
            {form({
              id: freeId(questions),
              type: hasPhoto ? "text" : "photo",
              label: "",
              required: false,
              max_length: null,
              options: [],
              fills: "",
            })}
          </li>
        )}
      </ol>
      {editing === null && (
        <div className="mt-2 flex items-center gap-3">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={questions.length >= MAX_QUESTIONS}
            onClick={() => setEditing("new")}
          >
            <PlusIcon weight="bold" aria-hidden="true" /> Add question
          </button>
          <span className={HELP}>
            {questions.length} of {MAX_QUESTIONS} · Etsy allows one photo upload
          </span>
        </div>
      )}
    </div>
  );
}

const PLACEHOLDER: Record<QuestionType, string> = {
  photo: "Upload a clear photo of…",
  text: "Name on the shirt",
  choice: "Pick a background colour",
};

function QuestionForm({
  question,
  others,
  textLimit,
  onSave,
  onCancel,
}: {
  question: CustomQuestion;
  /** The listing's other questions: one photo upload, and each variable filled once. */
  others: CustomQuestion[];
  textLimit: number;
  onSave: (question: CustomQuestion) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(question);
  const [options, setOptions] = useState(question.options.length ? question.options : ["", ""]);
  const set = (patch: Partial<CustomQuestion>) => setDraft({ ...draft, ...patch });
  const photoTaken = others.some((q) => q.type === "photo");
  const filledElsewhere = others.some((q) => q.fills === draft.fills);
  const kept = options.map((o) => o.trim()).filter(Boolean);
  const ready =
    draft.label.trim() !== "" &&
    VARIABLE.test(draft.fills) &&
    !filledElsewhere &&
    (draft.type !== "choice" || kept.length > 0);

  // `listing.yaml` refuses a limit or options on a type that has none.
  function finished(): CustomQuestion {
    return {
      ...draft,
      label: draft.label.trim(),
      max_length: draft.type === "text" ? (draft.max_length ?? null) : null,
      options: draft.type === "choice" ? kept : [],
    };
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border-[1.5px] border-accent bg-neutral-100 p-3">
      <div
        className="seg self-start [&_.seg-opt]:inline-flex [&_.seg-opt]:cursor-pointer [&_.seg-opt]:items-center [&_.seg-opt]:gap-[6px] [&_.seg-opt]:[border:0] [&_.seg-opt]:[font:inherit] [&_.seg-opt:disabled]:cursor-not-allowed [&_.seg-opt:disabled]:opacity-45"
        role="radiogroup"
        aria-label="Question type"
      >
        {TYPES.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={draft.type === t}
            disabled={t === "photo" && photoTaken}
            title={
              t === "photo" && photoTaken
                ? "This listing already has its one photo upload"
                : undefined
            }
            className={draft.type === t ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => set({ type: t })}
          >
            {TYPE_ICON[t]} {TYPE_LABEL[t]}
          </button>
        ))}
      </div>
      <div className={FIELD}>
        <label htmlFor={`${draft.id}-label`}>Question the buyer sees</label>
        <input
          id={`${draft.id}-label`}
          className="input"
          value={draft.label}
          placeholder={PLACEHOLDER[draft.type]}
          onChange={(e) => set({ label: e.target.value })}
        />
      </div>
      {draft.type === "text" && (
        <div className={`${FIELD} max-w-[160px]`}>
          <label htmlFor={`${draft.id}-max`}>Max characters</label>
          <input
            id={`${draft.id}-max`}
            className="input"
            type="number"
            min={1}
            value={draft.max_length ?? ""}
            placeholder={`${textLimit}, Etsy's default`}
            onChange={(e) => {
              const value = Number.parseInt(e.target.value, 10);
              set({ max_length: value > 0 ? value : null });
            }}
          />
        </div>
      )}
      {draft.type === "choice" && (
        <div className={FIELD}>
          <span className={LABEL}>Options</span>
          {options.map((option, i) => (
            <input
              key={i}
              className="input mb-[6px]"
              aria-label={`Option ${i + 1}`}
              value={option}
              placeholder={`Option ${i + 1}`}
              onChange={(e) => setOptions(options.map((o, j) => (j === i ? e.target.value : o)))}
            />
          ))}
          <button
            type="button"
            className={`${LINK} text-[length:inherit]`}
            onClick={() => setOptions([...options, ""])}
          >
            + Add option
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <label className="inline-flex items-center gap-[6px] text-[13px]">
          <input
            type="checkbox"
            checked={draft.required}
            onChange={(e) => set({ required: e.target.checked })}
          />{" "}
          Required
        </label>
        <span className="inline-flex items-center gap-[6px] text-[13px]">
          <label htmlFor={`${draft.id}-fills`}>Fills</label>
          <span className="inline-flex items-center gap-[2px] font-[ui-monospace,Consolas,monospace]">
            {"{"}
            <input
              id={`${draft.id}-fills`}
              className="input w-[96px] p-[3px_6px] text-[12.5px]"
              value={draft.fills}
              placeholder={draft.type === "photo" ? "subject" : "name"}
              onChange={(e) =>
                set({ fills: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })
              }
            />
            {"}"}
          </span>
          <span className={HELP}>
            {filledElsewhere ? `Another question fills {${draft.fills}}` : "in the style brief"}
          </span>
        </span>
      </div>
      <div className="flex gap-[6px]">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!ready}
          onClick={() => onSave(finished())}
        >
          Save question
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
