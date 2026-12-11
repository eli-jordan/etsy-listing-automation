import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { loadAppConfig } from "./api/appConfig";
import "./index.css";
// After index.css and before the phone and Tailwind sheets: the pages' own stylesheets sit there.
import { routes } from "./routes";
import { registerServiceWorker } from "./push/support";
import { listenForPushOpens } from "./push/useOpenFromPush";
import "./phone/index.css";
import "./tailwind.css";

void loadAppConfig();
registerServiceWorker();
listenForPushOpens();

const container = document.getElementById("root");
if (!container) {
  throw new Error("missing #root element");
}

// A data router: React Router's blocker, which useUnsavedWarning needs, exists only there.
const router = createBrowserRouter(routes);

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
