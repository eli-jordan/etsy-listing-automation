import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Navigate,
  Route,
  RouterProvider,
} from "react-router-dom";
import { CalibratorPage } from "./App";
import { loadAppConfig } from "./api/appConfig";
import "./index.css";
import { AppShell } from "./shell/AppShell";
import { AdminPage } from "./pages/admin/AdminPage";
import { BatchDeployPage } from "./pages/BatchDeployPage";
import { BatchesPage } from "./pages/BatchesPage";
import { BatchSummaryPage } from "./pages/BatchSummaryPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DeployEntry } from "./pages/deploy/DeployEntry";
import { ListingEditorPage } from "./pages/ListingEditorPage";
import { ListingTemplateEditorPage } from "./pages/ListingTemplateEditorPage";
import { ListingTemplatesPage } from "./pages/ListingTemplatesPage";
import { ListingsPage } from "./pages/ListingsPage";
import { NewBatchPage } from "./pages/NewBatchPage";
import { OrderPage } from "./pages/OrderPage";
import { OrdersPage } from "./pages/OrdersPage";
import { StagingPage } from "./pages/StagingPage";
import { registerServiceWorker } from "./push/support";
import "./phone/index.css";
import "./tailwind.css";

void loadAppConfig();
registerServiceWorker();

const container = document.getElementById("root");
if (!container) {
  throw new Error("missing #root element");
}

// A data router: React Router's blocker, which useUnsavedWarning needs, exists only there.
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<AppShell />}>
      <Route path="/" element={<DashboardPage />} />
      <Route path="/listings" element={<ListingsPage />} />
      <Route path="/listings/deploy/:runId" element={<BatchDeployPage />} />
      <Route path="/listings/new" element={<ListingEditorPage />} />
      <Route path="/listings/:name" element={<ListingEditorPage />} />
      <Route path="/listings/:name/deploy" element={<DeployEntry />} />
      <Route path="/listing-templates" element={<ListingTemplatesPage />} />
      <Route path="/listing-templates/new" element={<ListingTemplateEditorPage />} />
      <Route path="/listing-templates/:name" element={<ListingTemplateEditorPage />} />
      <Route path="/orders" element={<OrdersPage />} />
      <Route path="/orders/:receipt" element={<OrderPage />} />
      <Route path="/follow-ups" element={<Navigate to="/orders" replace />} />
      <Route path="/batches" element={<BatchesPage />} />
      <Route path="/batches/new" element={<NewBatchPage />} />
      <Route path="/batches/staging/:id" element={<StagingPage />} />
      <Route path="/batches/:id/add" element={<NewBatchPage />} />
      <Route path="/batches/:id" element={<BatchSummaryPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/templates" element={<CalibratorPage />} />
    </Route>,
  ),
);

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
