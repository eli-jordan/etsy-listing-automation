import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { AdminPage } from "../pages/admin/AdminPage";
import { BackupStatusProvider } from "../shell/BackupStatusProvider";

/** The Admin page at `/admin<search>`, under the shell's backup status, with `beside` (a probe
 * of the address, say) next to it. */
export function renderAdminPage(search = "", beside?: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[`/admin${search}`]}>
      <BackupStatusProvider>
        <AdminPage />
        {beside}
      </BackupStatusProvider>
    </MemoryRouter>,
  );
}
