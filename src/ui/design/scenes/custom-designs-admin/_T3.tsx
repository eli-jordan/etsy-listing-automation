import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FolderSimpleIcon } from "@phosphor-icons/react/dist/csr/FolderSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { type T3State, T3_PROJECTS } from "./_fixtures";
import { ToneIcon } from "./_parts";

/** The T3 project design runs start in: what it is, whether it's ready, and Set up. */
export function T3Block({ state, pickerOpen = false }: { state: T3State; pickerOpen?: boolean }) {
  if (state.kind === "none") {
    return (
      <div className="cda-t3">
        <T3Picker open={pickerOpen} />
        {!pickerOpen && (
          <span className="cda-row__hint">
            Pick the T3 Code project rooted at your workspace, or create one. Design runs start there.
          </span>
        )}
      </div>
    );
  }
  const { project } = state;
  const ready = state.kind === "ready";
  return (
    <div className="cda-t3">
      <div className="cda-t3__project">
        <FolderSimpleIcon size={20} />
        <div>
          <span className="cda-t3__name">{project.title}</span>
          <span className="cda-t3__root">{project.root}</span>
        </div>
        <span className="cda-status">
          <ToneIcon tone={ready ? "ok" : "warn"} />
          {ready ? "Ready" : "Needs setup"}
        </span>
        <button type="button" className="btn btn-ghost">
          Change
        </button>
      </div>
      {ready ? (
        <span className="cda-row__hint">Design runs find the skill, the repo, etsy-listings, t3 and this app.</span>
      ) : (
        <div className="cda-t3__fix" style={{ display: "flex", gap: 16, alignItems: "flex-end", justifyContent: "space-between" }}>
          <ul className="cda-gaps">
            {state.gaps.map((gap) => (
              <li key={gap.key}>
                <ToneIcon tone="warn" size={14} />
                {gap.message}
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-primary">
            Set up
          </button>
        </div>
      )}
    </div>
  );
}

/** A listbox of the T3 projects `t3 project list` knows; only one rooted at the workspace can
 * be picked. */
export function T3Picker({ open }: { open: boolean }) {
  return (
    <div className="cda-picker">
      <button type="button" className="cda-picker__trigger" aria-haspopup="listbox" aria-expanded={open}>
        <FolderSimpleIcon size={20} />
        <span style={{ flex: 1 }} className="cda-muted">
          Choose a T3 project
        </span>
        <CaretDownIcon size={16} />
      </button>
      {open && (
        <ul className="cda-picker__menu" role="listbox" aria-label="T3 projects">
          {T3_PROJECTS.map((project, index) => (
            <li
              key={project.id}
              role="option"
              aria-selected={false}
              aria-disabled={!project.atWorkspace}
              className={index === 0 ? "cda-picker__option cda-picker__option--active" : "cda-picker__option"}
            >
              <FolderSimpleIcon size={18} />
              <div>
                <span className="cda-t3__name">{project.title}</span>
                <span className="cda-t3__root">
                  {project.atWorkspace ? project.root : `${project.root} · not your workspace`}
                </span>
              </div>
              {project.atWorkspace && (
                <span className="tag tag-accent-2">
                  <CheckIcon size={11} style={{ marginRight: 4 }} />
                  Your workspace
                </span>
              )}
            </li>
          ))}
          <li className="cda-picker__sep" role="presentation" />
          <li role="option" aria-selected={false} className="cda-picker__option cda-picker__new">
            <PlusIcon size={18} />
            <div>Create a T3 project for this workspace</div>
          </li>
        </ul>
      )}
    </div>
  );
}
