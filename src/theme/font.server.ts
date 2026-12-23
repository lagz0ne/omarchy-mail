import { capsule, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { type FontRow, fontChoice, fontCss, themeApi } from "./contract";

type Face = FontRow & { readonly axes: string };

const fontList = tag<readonly Face[]>({
  label: "font.list",
  default: [
    { name: "system", family: "Nimbus Sans", note: "Swiss default, no download", axes: "" },
    {
      name: "inter",
      family: "Inter",
      note: "Neutral, made for screens",
      axes: "wght@400;500;600;700",
    },
    { name: "geist", family: "Geist", note: "Tight and modern", axes: "wght@400;500;600;700" },
    {
      name: "ibm-plex-sans",
      family: "IBM Plex Sans",
      note: "Engineered, a little warm",
      axes: "wght@400;500;600;700",
    },
    {
      name: "source-sans-3",
      family: "Source Sans 3",
      note: "Easy for long reading",
      axes: "wght@400;500;600;700",
    },
    {
      name: "work-sans",
      family: "Work Sans",
      note: "Open and friendly",
      axes: "wght@400;500;600;700",
    },
    {
      name: "manrope",
      family: "Manrope",
      note: "Geometric, compact",
      axes: "wght@400;500;600;700",
    },
    { name: "dm-sans", family: "DM Sans", note: "Soft geometric", axes: "wght@400;500;600;700" },
    { name: "figtree", family: "Figtree", note: "Clean and round", axes: "wght@400;500;600;700" },
    {
      name: "public-sans",
      family: "Public Sans",
      note: "Plain and sturdy",
      axes: "wght@400;500;600;700",
    },
    {
      name: "instrument-sans",
      family: "Instrument Sans",
      note: "Crisp grotesque",
      axes: "wght@400;500;600;700",
    },
    {
      name: "be-vietnam-pro",
      family: "Be Vietnam Pro",
      note: "Made for Vietnamese",
      axes: "wght@400;500;600;700",
    },
    { name: "noto-sans", family: "Noto Sans", note: "Every script", axes: "wght@400;500;600;700" },
    {
      name: "atkinson-hyperlegible",
      family: "Atkinson Hyperlegible",
      note: "Built for legibility",
      axes: "wght@400;700",
    },
  ],
});

const fontDir = tag<string>({ label: "font.dir", default: "" });

const choiceFile = tag<string>({ label: "font.choiceFile", default: "" });

const googleCss = tag<string>({
  label: "font.google",
  default: "https://fonts.googleapis.com/css2",
});

const agent = tag<string>({
  label: "font.agent",
  default:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
});

const fetcher = tag<(request: Request) => Promise<Response>>({
  label: "font.fetch",
  default: (request) => fetch(request),
});

const fallback = tag<string>({
  label: "font.fallback",
  default: '"Nimbus Sans", "Helvetica Neue", Helvetica, Arial, sans-serif',
});

const fileName = z.string().check(z.regex(/^[a-z0-9]+\.woff2$/));

export const loadFonts = operation({
  label: "font.list.load",
  input: z.object({}),
  depends: { fontList },
  run: ({ fontList }): FontRow[] =>
    fontList.map(({ name, family, note }) => ({ name, family, note })),
});

const download = operation({
  label: "font.download",
  input: z.object({ url: z.string() }),
  depends: { fetcher, agent },
  run: async ({ fetcher, agent }, { input, signal }) => {
    const answer = await fetcher(
      new Request(input.url, { headers: { "user-agent": agent }, signal }),
    ).catch(() => null);
    if (!answer?.ok) return null;

    return new Uint8Array(await answer.arrayBuffer());
  },
});

const keepFiles = operation({
  label: "font.keepFiles",
  input: z.object({ css: z.string() }),
  depends: { download, fontDir },
  run: async ({ download, fontDir }, { input }) => {
    const urls = [...new Set(input.css.match(/https:\/\/fonts\.gstatic\.com\/[^)\s'"]+/g) ?? [])];
    let css = input.css;

    for (const url of urls) {
      const name = `${Bun.hash(url).toString(36)}.woff2`;
      const file = Bun.file(`${fontDir}/files/${name}`);
      if (!(await file.exists())) {
        const bytes = await download.run({ input: { url } });
        if (bytes === null) return null;
        await Bun.write(file, bytes);
      }
      css = css.replaceAll(url, `/api/font/file/${name}`);
    }
    return css;
  },
});

export const faceCss = operation({
  label: "font.faceCss",
  input: z.object({ name: z.string() }),
  depends: { fontList, fontDir, googleCss, download, keepFiles },
  run: async ({ fontList, fontDir, googleCss, download, keepFiles }, { input }) => {
    const face = fontList.find((f) => f.name === input.name);
    if (!face?.axes) return null;

    const cached = Bun.file(`${fontDir}/${face.name}.css`);
    if (await cached.exists()) return cached.text();

    const query = new URLSearchParams({ family: `${face.family}:${face.axes}`, display: "swap" });
    const bytes = await download.run({ input: { url: `${googleCss}?${query}` } });
    const css =
      bytes === null
        ? null
        : await keepFiles.run({ input: { css: new TextDecoder().decode(bytes) } });
    if (css === null) return null;

    await Bun.write(cached, css);
    return css;
  },
});

const sheetFor = operation({
  label: "font.sheet",
  input: z.object({ name: z.string() }),
  depends: { fontList, faceCss, fallback },
  run: async ({ fontList, faceCss, fallback }, { input }) => {
    const face = fontList.find((f) => f.name === input.name);
    if (!face) return null;
    if (!face.axes) return "";

    const css = await faceCss.run({ input: { name: face.name } });
    return css === null ? null : `${css}\n:root{--font:"${face.family}",${fallback}}`;
  },
});

export const chooseFont = operation({
  label: "font.choose.do",
  input: themeApi["font.choose"].input,
  depends: {
    choice: fontChoice.atScope.controller,
    css: fontCss.atScope.controller,
    fontList,
    choiceFile,
    sheetFor,
  },
  run: async ({ choice, css, fontList, choiceFile, sheetFor }, { input }) => {
    if (!fontList.some((f) => f.name === input.name)) {
      return { kind: "unknown" as const, name: input.name };
    }
    const sheet = await sheetFor.run({ input });
    if (sheet === null) return { kind: "unreachable" as const, name: input.name };

    css.set(sheet);
    choice.set(input.name);
    if (choiceFile) await Bun.write(choiceFile, input.name);
    return { kind: "chosen" as const, name: input.name };
  },
});

const forever = { "cache-control": "public, max-age=31536000, immutable" };

export const fontFileRoute = operation({
  label: "route.fontFile",
  input: z.object({ file: z.string() }),
  depends: { fontDir },
  run: async ({ fontDir }, { input }) => {
    const name = fileName.safeParse(input.file);
    const file = name.success ? Bun.file(`${fontDir}/files/${name.data}`) : null;
    if (!file || !(await file.exists())) return new Response("no such font", { status: 404 });

    return new Response(file, { headers: { ...forever, "content-type": "font/woff2" } });
  },
});

export const fontPreviewRoute = operation({
  label: "route.fontPreview",
  input: z.object({ name: z.string() }),
  depends: { faceCss },
  run: async ({ faceCss }, { input }) => {
    const css = await faceCss.run({ input: { name: input.name } });
    if (css === null) {
      return new Response("", { status: 404, headers: { "content-type": "text/css" } });
    }

    return new Response(css, {
      headers: { "content-type": "text/css", "cache-control": "public, max-age=86400" },
    });
  },
});

export const fontServer = capsule({
  label: "font.server",
  config: { dir: fontDir, choiceFile, fetch: fetcher, google: googleCss, list: fontList },
  hooks: {
    async start({ config, next, run, load }) {
      await next();
      const saved = config.choiceFile
        ? await Bun.file(config.choiceFile)
            .text()
            .catch(() => "")
        : "";
      const name = z
        .catch(z.string().check(z.trim(), z.regex(/^[\w-]+$/)), "system")
        .parse(saved || "system");

      load(fontChoice, { role: "state", explain: "The font picked in the app" }).set("system");

      const meta = { role: "worker", explain: "Loads the picked font from its cache" } as const;
      if (name !== "system") await run(chooseFont, { input: { name } }, meta);
    },
  },
});
