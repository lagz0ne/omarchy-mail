import { fileURLToPath } from "node:url";

import { gates } from "@tinkered/cli/config";
import { tinker } from "@tinkered/cli/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const alias = { "~": at("tinker"), "@": at("src") };
/** The page draws with Preact, under React's names. The native app keeps React: its painter needs
 * it. The browser tests get the same alias, so they test what we ship. */
const page = { ...alias, react: "preact/compat", "react-dom": "preact/compat" };

export default defineConfig({
  // The page's half (`tinker build`, `tinker dev`): its folder and output, the page guard, and in
  // dev the paths that Bun answers. It does nothing in a test run.
  plugins: [tinker({ server: ["/rpc", "/api", "/oauth"] }), react()],
  resolve: { alias: page },
  test: {
    root: at("."),
    projects: [
      {
        // The server half and the scripts, on the Bun runtime (`bun --bun vp test`).
        resolve: { alias },
        test: {
          name: "server",
          root: at("."),
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/browser/**", "**/node_modules/**", "tests/.gen-*/**"],
        },
      },
      {
        // The page's modules, in a real Chromium.
        plugins: [react()],
        resolve: { alias: page },
        // Found up front, so a first run does not reload the page mid-test.
        optimizeDeps: {
          include: [
            "@tinkered/core/testing",
            "@tinkered/react",
            "react-dom/client",
            "@tanstack/react-router",
          ],
        },
        test: {
          name: "browser",
          root: at("."),
          include: ["tests/browser/**/*.test.tsx"],
          setupFiles: ["tests/browser/exits.setup.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
  // Markdown fences keep the line breaks we wrote.
  fmt: {
    embeddedLanguageFormatting: "off",
    sortImports: {
      customGroups: [{ groupName: "base", elementNamePattern: ["~/**"] }],
      groups: [
        "builtin",
        "external",
        "base",
        "internal",
        ["parent", "sibling", "index"],
        "style",
        "unknown",
      ],
    },
  },
  lint: {
    plugins: ["eslint", "typescript", "unicorn", "oxc", "import"],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      { name: "tinker", specifier: "@tinkered/cli/lint" },
    ],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      complexity: ["error", { max: 8 }],
      // A capsule root answers each call with a promise (Core ADR 0128): await it.
      "typescript/no-floating-promises": "error",
      "tinker/blank-lines": "error",
      "tinker/body-steps": "error",
      // Another capsule's cell is read through its export, or changed by its op (ADR 0123).
      "tinker/cell-write": "warn",
      curly: ["error", "multi-line"],
      "import/no-relative-parent-imports": "error",
      // Misreads Vite's `?raw` text imports as missing default exports.
      "import/default": "off",
    },
    // Type errors come from `bun run typecheck` (tsc), so the linter does not type check.
    options: { typeAware: true, typeCheck: false },
    overrides: [
      // Plain Node scripts have no tsconfig, so `@/` cannot reach them.
      {
        files: ["**/*.mjs", "**/*.js", "**/*.cjs"],
        rules: { "import/no-relative-parent-imports": "off" },
      },
      // The kind gate and the cast gate (`tinker check`, types stage): the app's own code.
      { files: ["src/**"], rules: gates },
    ],
  },
});
