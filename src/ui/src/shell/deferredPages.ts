/** Pages few visits need: each has code of its own, loaded the first time it opens or when the
 * person is about to open it. By address. */
export const DEFERRED_PAGES = {
  "/admin": () => import("../pages/admin/AdminPage"),
  "/templates": () => import("../App"),
  "/pinterest": () => import("../pages/pinterest/PinterestPage"),
  "/graphic-components": () => import("../pages/GraphicComponentsPage"),
  "/listings/deploy": () => import("../pages/BatchDeployPage"),
};
