import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { type ReactNode, useState } from "react";
import type { CustomQuestion, QuestionType } from "../../../api/customListings";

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
export const TEXT_LIMIT = 256;

function freeId(questions: CustomQuestion[]): string {
  const taken = new Set(questions.map((q) => q.id));
  let n = Date.now();
  while (taken.has(`q${n.toString(36)}`)) n += 1;
  return `q${n.toString(36)}`;
}

/** The buyer's Etsy personalization questions, in order, with the add and edit form. */
export function QuestionsEditor({
  questions,
  onChange,
}: {
  questions: CustomQuestion[];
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
      onSave={save}
      onCancel={() => setEditing(null)}
    />
  );

  return (
    <div className="le-qs">
      <ol className="le-qlist">
        {questions.map((q, i) =>
          editing === q.id ? (
            <li key={q.id}>{form(q)}</li>
          ) : (
            <li key={q.id} className="le-q">
              <span className="le-q__n">{i + 1}</span>
              <span className="le-q__icon">{TYPE_ICON[q.type]}</span>
              <button type="button" className="le-q__body" onClick={() => setEditing(q.id)}>
                <span className="le-q__text">{q.label}</span>
                <span className="le-q__meta">
                  {TYPE_LABEL[q.type]}
                  {q.max_length ? ` · up to ${q.max_length}` : ""} ·{" "}
                  {q.required ? "Required" : "Optional"} · fills{" "}
                  <code className="le-var">{`{${q.fills}}`}</code>
                </span>
              </button>
              <button
                type="button"
                className="le-icon-btn"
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
        <div className="le-qs__foot">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={questions.length >= MAX_QUESTIONS}
            onClick={() => setEditing("new")}
          >
            <PlusIcon weight="bold" aria-hidden="true" /> Add question
          </button>
          <span className="le-help">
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
  onSave,
  onCancel,
}: {
  question: CustomQuestion;
  /** The listing's other questions: one photo upload, and each variable filled once. */
  others: CustomQuestion[];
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
    <div className="le-qform">
      <div className="seg le-qform__types" role="radiogroup" aria-label="Question type">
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
      <div className="field le-field">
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
        <div className="field le-field le-field--short">
          <label htmlFor={`${draft.id}-max`}>Max characters</label>
          <input
            id={`${draft.id}-max`}
            className="input"
            type="number"
            min={1}
            value={draft.max_length ?? ""}
            placeholder={`${TEXT_LIMIT}, Etsy's default`}
            onChange={(e) => {
              const value = Number.parseInt(e.target.value, 10);
              set({ max_length: value > 0 ? value : null });
            }}
          />
        </div>
      )}
      {draft.type === "choice" && (
        <div className="field le-field">
          <span className="le-label">Options</span>
          {options.map((option, i) => (
            <input
              key={i}
              className="input le-opt"
              aria-label={`Option ${i + 1}`}
              value={option}
              placeholder={`Option ${i + 1}`}
              onChange={(e) => setOptions(options.map((o, j) => (j === i ? e.target.value : o)))}
            />
          ))}
          <button type="button" className="le-link" onClick={() => setOptions([...options, ""])}>
            + Add option
          </button>
        </div>
      )}
      <div className="le-qform__row">
        <label className="le-check">
          <input
            type="checkbox"
            checked={draft.required}
            onChange={(e) => set({ required: e.target.checked })}
          />{" "}
          Required
        </label>
        <span className="le-qform__fills">
          <label htmlFor={`${draft.id}-fills`}>Fills</label>
          <span className="le-var-input">
            {"{"}
            <input
              id={`${draft.id}-fills`}
              className="input"
              value={draft.fills}
              placeholder={draft.type === "photo" ? "subject" : "name"}
              onChange={(e) =>
                set({ fills: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })
              }
            />
            {"}"}
          </span>
          <span className="le-help">
            {filledElsewhere ? `Another question fills {${draft.fills}}` : "in the style brief"}
          </span>
        </span>
      </div>
      <div className="le-qform__btns">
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
