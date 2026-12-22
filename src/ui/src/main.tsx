import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "./proto/flags";
import { loadAppConfig, recordsTimings } from "./api/appConfig";
import "./fonts.css";
import "./index.css";
// After index.css and before the phone and Tailwind sheets: the pages' own stylesheets sit there.
import { routes } from "./routes";
import { registerServiceWorker } from "./push/support";
import { listenForPushOpens } from "./push/useOpenFromPush";
import { stopReporting } from "./telemetry/report";
import { startTelemetry } from "./telemetry/start";
import "./phone/index.css";
import "./tailwind.css";
import "./proto/proto.css";
import "./proto/round2.css";

void loadAppConfig().then(() => {
  if (!recordsTimings()) stopReporting();
});
registerServiceWorker();
listenForPushOpens();

const container = document.getElementById("root");
if (!container) {
  throw new Error("missing #root element");
}

// A data router: React Router's blocker, which useUnsavedWarning needs, exists only there.
const router = createBrowserRouter(routes);
startTelemetry(router);

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
