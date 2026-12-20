import { type ComponentType, lazy, type ReactNode, Suspense } from "react";
import { Navigate, type Params, type RouteObject } from "react-router-dom";
import { LoadingLine } from "./components/ui/EmptyState";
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
import { AppShell } from "./shell/AppShell";
import type { PageTitle } from "./shell/pageTitle";

/** A page few visits need, loaded with its own code the first time it opens. */
function deferred<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
): () => ReactNode {
  const Page = lazy<ComponentType>(() => load().then((module) => ({ default: module[name] })));
  return function DeferredPage() {
    return (
      <Suspense fallback={<LoadingLine />}>
        <Page />
      </Suspense>
    );
  };
}

const CalibratorPage = deferred(() => import("./App"), "CalibratorPage");
const AdminPage = deferred(() => import("./pages/admin/AdminPage"), "AdminPage");
const BatchDeployPage = deferred(() => import("./pages/BatchDeployPage"), "BatchDeployPage");
// PROTOTYPE (throwaway): the Pinterest pin review, fake data in memory (pages/pinterestPrototype).
const pinterest = () => import("./pages/pinterestPrototype/PinterestPrototype");
const PinterestPage = deferred(pinterest, "PinterestPage");
const PinterestReviewPage = deferred(pinterest, "PinterestReviewPage");
const PinterestFillPage = deferred(pinterest, "PinterestFillPage");
const PinterestSettingsPage = deferred(pinterest, "PinterestSettingsPage");
const PinterestBoardsPage = deferred(pinterest, "PinterestBoardsPage");
const PinterestStatsPage = deferred(pinterest, "PinterestStatsPage");
const PinterestPlanPage = deferred(pinterest, "PinterestPlanPage");
const PinterestPushPage = deferred(pinterest, "PinterestPushPage");
const GraphicComponentsPage = deferred(
  () => import("./pages/GraphicComponentsPage"),
  "GraphicComponentsPage",
);

/** A listing or template page leads its tab title with the thing's name. */
const byName: PageTitle = ({ name = "" }: Params) => name;

/** A section of the listing editor opens at its own address (phone listing editor, plan P3): on
 * a phone its own screen, on a desktop its tab. The editor stays mounted across them. */
const sectionOf = (handle: PageTitle): RouteObject => ({
  path: ":section",
  element: null,
  handle,
});

/** Every page, each with its tab title as its `handle`. */
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: "/", element: <DashboardPage />, handle: "Dashboard" },
      { path: "/listings", element: <ListingsPage />, handle: "Listings" },
      {
        path: "/listings/deploy/:runId",
        element: <BatchDeployPage />,
        handle: "Deploying listings",
      },
      {
        path: "/listings/new",
        element: <ListingEditorPage />,
        handle: "New listing",
        children: [sectionOf("New listing")],
      },
      {
        path: "/listings/:name",
        element: <ListingEditorPage />,
        handle: byName,
        // The image editor opens over the listing page, which stays mounted (useImageEditorRoute).
        children: [{ path: "images/:entryId", element: null, handle: byName }, sectionOf(byName)],
      },
      {
        path: "/listings/:name/deploy",
        element: <DeployEntry />,
        handle: ({ name = "" }: Params) => `Deploy ${name}`,
      },
      {
        path: "/listing-templates",
        element: <ListingTemplatesPage />,
        handle: "Listing Templates",
      },
      {
        path: "/listing-templates/new",
        element: <ListingTemplateEditorPage />,
        handle: "New listing template",
        children: [sectionOf("New listing template")],
      },
      {
        path: "/listing-templates/:name",
        element: <ListingTemplateEditorPage />,
        handle: byName,
        children: [sectionOf(byName)],
      },
      { path: "/orders", element: <OrdersPage />, handle: "Orders" },
      {
        path: "/orders/:receipt",
        element: <OrderPage />,
        handle: ({ receipt = "" }: Params) => `Order #${receipt}`,
      },
      { path: "/follow-ups", element: <Navigate to="/orders" replace /> },
      { path: "/pinterest", element: <PinterestPage />, handle: "Pinterest" },
      { path: "/pinterest/review", element: <PinterestReviewPage />, handle: "Review pins" },
      { path: "/pinterest/pin/:id", element: <PinterestPage />, handle: "Pin" },
      { path: "/pinterest/fill/:slot", element: <PinterestFillPage />, handle: "Fill a day" },
      {
        path: "/pinterest/settings",
        element: <PinterestSettingsPage />,
        handle: "Pinterest settings",
      },
      {
        path: "/pinterest/settings/boards",
        element: <PinterestBoardsPage />,
        handle: "Boards and holidays",
      },
      { path: "/pinterest/stats", element: <PinterestStatsPage />, handle: "Pin stats" },
      { path: "/pinterest/plan", element: <PinterestPlanPage />, handle: "Pinterest plan" },
      { path: "/batches", element: <BatchesPage />, handle: "Batches" },
      { path: "/batches/new", element: <NewBatchPage />, handle: "New batch" },
      { path: "/batches/staging/:id", element: <StagingPage />, handle: "Staged designs" },
      { path: "/batches/:id/add", element: <NewBatchPage />, handle: "Batch" },
      { path: "/batches/:id", element: <BatchSummaryPage />, handle: "Batch" },
      { path: "/admin", element: <AdminPage />, handle: "Admin" },
      { path: "/templates", element: <CalibratorPage />, handle: "Mockup Templates" },
      {
        path: "/graphic-components",
        element: <GraphicComponentsPage />,
        handle: "Graphic components",
      },
      {
        path: "/graphic-components/:id",
        element: <GraphicComponentsPage />,
        handle: "Graphic components",
      },
    ],
  },
  // PROTOTYPE (throwaway): the fake lock screen, outside the shell.
  { path: "/pinterest/push", element: <PinterestPushPage />, handle: "Pinterest push" },
];
