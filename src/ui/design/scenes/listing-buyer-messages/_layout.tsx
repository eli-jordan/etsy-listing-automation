import "./_fakeApi";
import "../../../src/phone/index.css";
import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../../../src/shell/AppShell";
import "../../../src/pages/admin/admin.css";
import "./_lbm.css";

/** The app's real shell, parked on the custom listing so the nav marks Listings. */
export default function ListingBuyerMessagesLayout({ children }: { children: ReactNode }) {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/listings/western-pet-portrait" element={children} />
      </Route>
      <Route path="*" element={<Navigate to="/listings/western-pet-portrait" replace />} />
    </Routes>
  );
}
