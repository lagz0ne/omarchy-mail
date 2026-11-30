import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { afterAll, expect, test } from "vite-plus/test";

import { fontChoice, fontCss } from "@/theme/contract";
import {
  chooseFont,
  fontFileRoute,
  fontPreviewRoute,
  fontServer,
  loadFonts,
} from "@/theme/font.server";
import { themeSheetRoute } from "@/theme/theme.server";

const folder = mkdtempSync(join(tmpdir(), "font-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const google = (calls: string[], up: { on: boolean }) => async (request: Request) => {
  calls.push(request.url);

  if (!up.on) throw new Error("offline");
  if (request.url.includes("missing")) return new Response("", { status: 404 });
  if (request.url.startsWith("https://fonts.gstatic.com/")) return new Response("WOFF2");

  const broken = request.url.includes("Geist") ? "https://fonts.gstatic.com/s/missing.woff2" : "";
  return new Response(
    `@font-face{font-family:'X';src:url(https://fonts.gstatic.com/s/a.woff2) format('woff2')}` +
      `@font-face{font-family:'X';src:url(https://fonts.gstatic.com/s/a.woff2) format('woff2')}` +
      (broken ? `@font-face{src:url(${broken})}` : ""),
  );
};

test("a font is fetched once, kept on disk, served forever, and survives a restart", async () => {
  const dir = join(folder, "one");
  const choiceFile = join(folder, "one-choice");
  const calls: string[] = [];
  const up = { on: true };
  const fetch = google(calls, up);
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), fontServer({ dir, choiceFile, fetch })],
  }).ready;

  expect(app.run(loadFonts, { input: {} }).map((f) => f.name)).toContain("inter");
  expect(await app.run(chooseFont, { input: { name: "comic" } })).toEqual({
    kind: "unknown",
    name: "comic",
  });

  expect(await app.run(chooseFont, { input: { name: "inter" } })).toEqual({
    kind: "chosen",
    name: "inter",
  });
  expect(app.resolve(fontChoice)).toBe("inter");
  const css = app.resolve(fontCss);
  expect(css).toContain('--font:"Inter"');
  expect(css).not.toContain("gstatic");
  expect(calls.filter((u) => u.includes("gstatic"))).toHaveLength(1);

  const file = css.match(/\/api\/font\/file\/([a-z0-9]+\.woff2)/)?.[1] ?? "";
  const served = await app.run(fontFileRoute, { input: { file } });
  expect(served.status).toBe(200);
  expect(served.headers.get("cache-control")).toContain("immutable");
  expect(await served.text()).toBe("WOFF2");
  expect((await app.run(fontFileRoute, { input: { file: "../x.woff2" } })).status).toBe(404);
  expect((await app.run(fontFileRoute, { input: { file: "nope.woff2" } })).status).toBe(404);

  const sheet = await app.run(themeSheetRoute);
  expect(await sheet.text()).toContain('--font:"Inter"');

  expect(await app.run(chooseFont, { input: { name: "system" } })).toEqual({
    kind: "chosen",
    name: "system",
  });
  expect(app.resolve(fontCss)).toBe("");

  up.on = false;
  expect(await app.run(chooseFont, { input: { name: "manrope" } })).toEqual({
    kind: "unreachable",
    name: "manrope",
  });
  up.on = true;
  expect(await app.run(chooseFont, { input: { name: "geist" } })).toEqual({
    kind: "unreachable",
    name: "geist",
  });

  const preview = await app.run(fontPreviewRoute, { input: { name: "dm-sans" } });
  expect(preview.status).toBe(200);
  expect(calls.at(-1)).toContain("DM+Sans");
  expect((await app.run(fontPreviewRoute, { input: { name: "system" } })).status).toBe(404);

  await app.run(chooseFont, { input: { name: "inter" } });
  await app.close();

  const before = calls.length;
  const again = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), fontServer({ dir, choiceFile, fetch })],
  }).ready;
  expect(again.resolve(fontChoice)).toBe("inter");
  expect(again.resolve(fontCss)).toContain('--font:"Inter"');
  expect(calls.length).toBe(before);
  await again.close();

  writeFileSync(choiceFile, "../bad");
  const fresh = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), fontServer({ dir, choiceFile, fetch })],
  }).ready;
  expect(fresh.resolve(fontChoice)).toBe("system");
  await fresh.close();
});
