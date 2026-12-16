import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { ErrorText } from "../../../components/ui/ErrorText";
import { IconButton } from "../../../components/ui/IconButton";
import { MenuItem } from "../../../components/ui/Menu";
import { errorMessage } from "../../../errors";
import { useIsPhone } from "../../../phone/usePhone";
import { KINDS } from "../../core/model";
import type { Kind } from "../../core/types";
import { Section } from "./controls";
import { KindIcon } from "./KindIcon";
import { Picker } from "./Picker";
import { usePicker } from "./usePicker";

const kinds = Object.entries(KINDS) as [Kind, { label: string }][];

/** A panel section of fields or variables; + Add opens `menu`, the kinds a new one can have, then
 * selects the new one's name, except on a phone, whose keyboard would cover it. */
export function KindSection({
  title,
  menu,
  onAdd,
  children,
}: {
  title: string;
  menu: string;
  onAdd: (kind: Kind) => void;
  children: ReactNode;
}) {
  const { root, anchor, position, close, toggle } = usePicker(232, 210);
  const phone = useIsPhone();
  const add = (kind: Kind) => {
    flushSync(() => onAdd(kind));
    close();
    if (phone) return;
    const section = root.current?.closest("section");
    const name = [...(section?.querySelectorAll<HTMLInputElement>(".editor-card-name") ?? [])].at(
      -1,
    );
    name?.focus();
    name?.select();
  };
  return (
    <Section
      title={title}
      aside={
        <span ref={root}>
          <button
            ref={anchor}
            type="button"
            className="btn-link editor-section-add"
            aria-haspopup="menu"
            aria-expanded={position !== null}
            onClick={toggle}
          >
            + Add
          </button>
          {position && (
            <Picker label={menu} style={position} onClose={close}>
              <div role="menu" aria-label={menu} className="editor-kind-menu">
                <div className="editor-kind-menu-title">{menu}</div>
                {kinds.map(([kind, info]) => (
                  <MenuItem key={kind} onClick={() => add(kind)}>
                    <KindIcon kind={kind} />
                    {info.label}
                  </MenuItem>
                ))}
              </div>
            </Picker>
          )}
        </span>
      }
    >
      {children}
    </Section>
  );
}

/** A listing field or a component variable: its kind, its name and reference path, and its
 * value as `children`. A new name is given on Enter or on leaving the box. */
export function NamedValueCard({
  label,
  kind,
  path,
  onRename,
  onKind,
  onRemove,
  actions,
  children,
}: {
  label: string;
  kind: Kind;
  path: string;
  onRename: (label: string) => void | Promise<void>;
  onKind: (kind: Kind) => void;
  onRemove: () => void;
  /** More buttons before Remove, given whether a rename is still running. */
  actions?: (busy: boolean) => ReactNode;
  children: ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rename = async () => {
    const next = draft?.trim();
    if (busy) return;
    if (!next || next === label) return setDraft(null);
    setBusy(true);
    setError("");
    try {
      await onRename(next);
      setDraft(null);
    } catch (reason) {
      setError(errorMessage(reason, "Couldn't rename it."));
    }
    setBusy(false);
  };
  return (
    <div className="editor-field-card" role="group" aria-label={label}>
      <div className="flex items-center gap-1.5">
        <span className="editor-card-kind" title={KINDS[kind].label}>
          <KindIcon kind={kind} />
          <select
            aria-label={`Kind of ${label}`}
            value={kind}
            disabled={busy}
            onChange={(event) => onKind(event.target.value as Kind)}
          >
            {kinds.map(([value, info]) => (
              <option key={value} value={value}>
                {info.label}
              </option>
            ))}
          </select>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <input
            className="editor-card-name"
            aria-label={`Name of ${label}`}
            value={draft ?? label}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          <code>{path}</code>
        </span>
        <span className="editor-card-actions">
          {actions?.(busy)}
          <IconButton label={`Remove ${label}`} disabled={busy} onClick={onRemove}>
            <TrashIcon aria-hidden="true" />
          </IconButton>
        </span>
      </div>
      {children}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
