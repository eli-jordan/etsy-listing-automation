import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { AdminPage } from "../pages/admin/AdminPage";
import { BackupPoll } from "./BackupPoll";

/** The Admin page at `/admin<search>`, under the shell's backup poll, with `beside` (a probe of
 * the address, say) next to it. */
export function renderAdminPage(search = "", beside?: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[`/admin${search}`]}>
      <BackupPoll />
      <AdminPage />
      {beside}
    </MemoryRouter>,
  );
}
