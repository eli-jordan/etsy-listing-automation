import { useCallback } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { isSection, type SectionId } from "./sections";

/** Set on the history entry a section row opens, so the section's Back can return to it. */
interface FromList {
  fromList?: boolean;
}

/**
 * A section is an address (plan P3): `/listings/:name/<section>`, and the same under
 * `/listing-templates/` and `/listings/new`. Back, reload and a shared link all work, and the
 * second path segment already hides the shell's tab bar.
 *
 * `close` steps back when the list opened the section (the phone's own Back does the same) and
 * otherwise replaces the address with the listing's.
 */
export function useSectionAddress(): {
  section: SectionId | null;
  open: (id: SectionId) => void;
  close: () => void;
  /** Where a section row links. */
  to: (id: SectionId) => { pathname: string; search: string };
} {
  const params = useParams<{ section?: string }>();
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const section = isSection(params.section) ? params.section : null;
  const base =
    params.section === undefined ? pathname : pathname.slice(0, pathname.lastIndexOf("/"));
  const to = useCallback(
    (id: SectionId) => ({ pathname: `${base.replace(/\/$/, "")}/${id}`, search }),
    [base, search],
  );
  const open = useCallback(
    (id: SectionId) => navigate(to(id), { state: { fromList: true } satisfies FromList }),
    [navigate, to],
  );
  const fromList = (state as FromList | null)?.fromList === true;
  const close = useCallback(() => {
    if (fromList) navigate(-1);
    else navigate({ pathname: base, search }, { replace: true });
  }, [fromList, navigate, base, search]);
  return { section, open, close, to };
}
