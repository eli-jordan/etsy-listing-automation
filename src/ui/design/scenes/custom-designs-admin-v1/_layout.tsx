import "./_fakeApi";
import "../../../src/phone/index.css";
import "./_cda.css";
import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../../../src/shell/AppShell";
import "../../../src/pages/admin/admin.css";
import "../../../src/pages/admin/settings.css";

/** The app's real shell, parked on the Admin page so the nav marks Admin. */
export default function CustomDesignsAdminLayout({ children }: { children: ReactNode }) {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/admin" element={children} />
      </Route>
      <Route path="*" element={<Navigate to="/admin?section=custom" replace />} />
    </Routes>
  );
}
