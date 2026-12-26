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
import { DEFERRED_PAGES } from "./shell/deferredPages";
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

const CalibratorPage = deferred(DEFERRED_PAGES["/templates"], "CalibratorPage");
const AdminPage = deferred(DEFERRED_PAGES["/admin"], "AdminPage");
const BatchDeployPage = deferred(DEFERRED_PAGES["/listings/deploy"], "BatchDeployPage");
const PinterestPage = deferred(DEFERRED_PAGES["/pinterest"], "PinterestPage");
const ReviewPage = deferred(DEFERRED_PAGES["/batches/:id/review"], "ReviewPage");
const GraphicComponentsPage = deferred(
  DEFERRED_PAGES["/graphic-components"],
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
      { path: "/pinterest/year", element: <PinterestPage />, handle: "Pinterest year" },
      { path: "/pinterest/stats", element: <PinterestPage />, handle: "Pin stats" },
      { path: "/pinterest/pin/:id", element: <PinterestPage />, handle: "Pinterest pin" },
      { path: "/pinterest/fill/:week/:slot", element: <PinterestPage />, handle: "Fill a pin day" },
      {
        path: "/pinterest/settings",
        element: <PinterestPage />,
        handle: "Pinterest settings",
      },
      { path: "/batches", element: <BatchesPage />, handle: "Batches" },
      { path: "/batches/new", element: <NewBatchPage />, handle: "New batch" },
      { path: "/batches/staging/:id", element: <StagingPage />, handle: "Staged designs" },
      { path: "/batches/:id/add", element: <NewBatchPage />, handle: "Batch" },
      { path: "/batches/:id", element: <BatchSummaryPage />, handle: "Batch" },
      // One listing after another in the same page, which stays mounted.
      { path: "/batches/:id/review/:row?", element: <ReviewPage />, handle: "Batch review" },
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
];
