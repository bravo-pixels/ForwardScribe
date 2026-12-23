import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";
import { readFileSync } from "node:fs";

// The app's version, shown in Settings. tauri.conf.json is what the release build stamps
// into the app bundle, so it's the one source of truth.
const appVersion = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version;

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    tailwindcss(),
    !process.env.VITEST ? reactRouter() : null,
    tsconfigPaths()
  ],
  // Without these, a cold dev server discovers them on first page load, re-optimizes,
  // and forces a full reload mid-session (failing e2e tests run against it).
  optimizeDeps: {
    include: [
      "@tauri-apps/api/core",
      "@tauri-apps/api/window",
      "@tauri-apps/plugin-dialog",
      "@tauri-apps/plugin-fs",
      "fflate",
      "i18next",
      "jspdf",
      "lucide-react",
      "react-i18next",
    ],
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/unit/**/*.{test,spec}.{ts,tsx}"],
  },
});
