import { defineConfig } from "vitest/config";

export default defineConfig({
  // panel.test.ts reads the app's stylesheet, outside this package.
  server: { fs: { allow: [".", "../../ui/src"] } },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"], css: true },
});
