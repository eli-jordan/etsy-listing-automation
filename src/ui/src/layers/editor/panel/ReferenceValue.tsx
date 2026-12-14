import { type ReactNode, use, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Alert } from "../../../components/ui/Alert";
import { Chip } from "../../../components/ui/Chip";
import { Tip } from "../../../components/ui/Tip";
import { describeRef, envFor, evaluate, refOf, singleRef } from "../../core/refs";
import type { Env, Issue, Kind } from "../../core/types";
import { pictureUrl } from "../pictureUrl";
import { Pictures } from "./pictures";
import { Picker } from "./Picker";
import { usePicker } from "./usePicker";
import { ReferenceList } from "./ReferenceList";
import { referenceChoices } from "./referenceChoices";
import type { ReferenceScope } from "./RefInput";
import type { ValueProps } from "./ValueField";
import { KindIcon } from "./KindIcon";
import { refLabel } from "../layerList";

export function ReferenceIssues({ issues }: { issues: Issue[] }) {
  const distinct = [...new Map(issues.map((issue) => [issue.message, issue])).values()];
  if (!distinct.length) return null;
  return (
    <Alert
      className="editor-ref-issues"
      tone={distinct.some((issue) => issue.level === "error") ? "danger" : "warn"}
    >
      <span>{distinct.map((issue) => issue.message).join(". ")}</span>
    </Alert>
  );
}

export function ReferenceTip({ path, env, rect }: { path: string; env: Env; rect: DOMRect }) {
  const { assets } = use(Pictures);
  const meta = describeRef(path, env.ctx, env.vars);
  const result = evaluate(refOf(path), meta?.type ?? "text", env);
  return createPortal(
    <span
      className="layer-editor-chrome editor-ref-tip"
      style={{
        position: "fixed",
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 248)),
        top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 180)),
      }}
    >
      <Tip>
        <b>{refLabel(path, env.ctx, env.vars)}</b>
        <code>{path}</code>
        {meta?.type === "image" && result.value ? (
          <img src={pictureUrl(String(result.value), assets)} alt={`${meta.label} on this image`} />
        ) : (
          <span>{String(result.value ?? "No value")}</span>
        )}
        {result.issues.map((issue) => (
          <small key={issue.message}>{issue.message}</small>
        ))}
      </Tip>
    </span>,
    document.body,
  );
}

export function ReferenceControl({
  label,
  value,
  onChange,
  kind,
  fallback,
  children,
  where = "free",
  previewWhere = where,
  vars = [],
}: ValueProps &
  ReferenceScope & {
    kind: Kind;
    fallback: ValueProps["value"];
    children: ReactNode;
  }) {
  const { context } = use(Pictures);
  const env = envFor(context, { where: previewWhere, vars });
  const { root, anchor, position, toggle, close } = usePicker(360);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [tip, setTip] = useState<DOMRect | null>(null);
  const list = useId();
  const path = singleRef(value);
  const meta = path ? describeRef(path, context, vars) : null;
  const issues = evaluate(value, kind, env).issues;
  const warning = issues.length ? "missing" : "ok";
  const state = issues.some((issue) => issue.level === "error") ? "error" : warning;
  const items = referenceChoices(envFor(context, { where, vars }), kind, query);
  const pick = (next: string) => {
    onChange(refOf(next));
    close();
  };
  return (
    <div className="w-full min-w-0">
      <span ref={root} className="flex min-w-0 items-start gap-1">
        <span className="min-w-0 flex-1">
          {path ? (
            <span
              className="editor-ref-solo"
              data-state={state}
              onMouseEnter={(event) => setTip(event.currentTarget.getBoundingClientRect())}
              onMouseLeave={() => setTip(null)}
            >
              <Chip
                onRemove={() => {
                  setTip(null);
                  onChange(fallback);
                }}
                removeLabel={`Stop using ${refLabel(path, context, vars)}`}
              >
                <KindIcon kind={meta?.type ?? kind} />
                {refLabel(path, context, vars)}
              </Chip>
              {tip && <ReferenceTip path={path} env={env} rect={tip} />}
            </span>
          ) : (
            children
          )}
        </span>
        <button
          ref={anchor}
          type="button"
          className="btn-icon"
          aria-label={`Use a reference for ${label}`}
          aria-expanded={position !== null}
          aria-haspopup="dialog"
          onClick={() => {
            setQuery("");
            setActive(0);
            toggle();
          }}
        >
          {"{}"}
        </button>
        {position && (
          <Picker label="Choose reference" style={position} onClose={close}>
            <input
              className="editor-font-search"
              aria-label="Search references"
              placeholder="Search listing data"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                const item = items[active];
                if (event.key.startsWith("Arrow")) {
                  event.stopPropagation();
                  event.preventDefault();
                  setActive(
                    Math.max(
                      0,
                      Math.min(items.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)),
                    ),
                  );
                } else if (event.key === "Enter" && item) {
                  event.preventDefault();
                  pick(item.path);
                }
              }}
            />
            <ReferenceList id={list} items={items} active={active} onPick={pick} />
          </Picker>
        )}
      </span>
      <ReferenceIssues issues={issues} />
    </div>
  );
}
