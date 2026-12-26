import { graphicComponentsQuery } from "../api/queries";
import { queryClient } from "./query";

/** Pages few visits need: each has code of its own, loaded the first time it opens or when the
 * person is about to open it. By address. */
export const DEFERRED_PAGES = {
  "/admin": () => import("../pages/admin/AdminPage"),
  "/templates": () => import("../App"),
  "/pinterest": () => import("../pages/pinterest/PinterestPage"),
  "/graphic-components": () => {
    // Its canvas is most of what it loads, and its list needn't wait for that.
    void queryClient.prefetchQuery(graphicComponentsQuery);
    return import("../pages/GraphicComponentsPage");
  },
  "/batches/:id/review": () => import("../pages/review/ReviewPage"),
  "/listings/deploy": () => import("../pages/BatchDeployPage"),
};
