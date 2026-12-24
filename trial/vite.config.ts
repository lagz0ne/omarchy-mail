import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The trial's checks come from the source of a tinkered checkout, on the branch of the trial. */
const tinkered = process.env.TINKERED ?? at("../../tinkered");
const cli = `${tinkered}/packages/cli`;

export default defineConfig({
  resolve: {
    alias: {
      "@tinkered/cli/walk": `${cli}/dist/walk.mjs`,
      "@tinkered/cli/model": `${cli}/src/model/index.ts`,
      "fast-check": `${cli}/node_modules/fast-check`,
      "~": at("../tinker"),
      "@": at("../src"),
    },
  },
  test: { name: "trial", root: at(".."), include: ["trial/*.test.ts"] },
});
