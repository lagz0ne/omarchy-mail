import { readdir } from "node:fs/promises";

import { capsule, namespace, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { fontCss, type Swatch, themeApi, themeChoice, themeCss } from "./contract";
import { chooseFont, loadFonts } from "./font.server";

const colorsFile = tag<string>({ label: "theme.file" });

const every = tag<number>({ label: "theme.every", default: 1_500 });

const hex = z.string().check(z.regex(/^#[0-9a-fA-F]{6}$/));

const colors = z.object({
  mode: z._default(z.enum(["dark", "light"]), "dark"),
  background: z._default(hex, "#101315"),
  dark_background: z._default(hex, "#0c0e10"),
  darker_background: z._default(hex, "#080a0b"),
  lighter_background: z._default(hex, "#101315"),
  foreground: z._default(hex, "#cacccc"),
  dark_foreground: z._default(hex, "#4b4e55"),
  bright_foreground: z._default(hex, "#a5aeb4"),
  muted: z._default(hex, "#4b4e55"),
  accent: z._default(hex, "#798186"),
  selection: z._default(hex, "#343d41"),
  bright_red: z._default(hex, "#de6145"),
  red: z._default(hex, "#565d60"),
  yellow: z._default(hex, "#d9dbdc"),
  green: z._default(hex, "#9fa5a9"),
  cyan: z._default(hex, "#707070"),
  blue: z._default(hex, "#798186"),
  magenta: z._default(hex, "#aeaeae"),
});

const tomlOf = operation({
  label: "theme.toml",
  input: z.string(),
  run: (_, { input }): unknown => {
    try {
      return Bun.TOML.parse(input);
    } catch {
      return null;
    }
  },
});

export const colorsOf = operation({
  label: "theme.colors",
  input: z.string(),
  depends: { tomlOf },
  run: ({ tomlOf }, { input }) => {
    const raw = tomlOf.run({ input });
    if (raw === null) return null;

    const found = colors.safeParse(raw);
    return found.success ? found.data : colors.parse({});
  },
});

const looknfeel = tag<string>({ label: "theme.looknfeel", default: "" });

const rounding = tag<{ readonly radius: number; readonly power: number }>({
  label: "theme.rounding",
  default: { radius: 0, power: 2 },
});

const setting = z.coerce.number().check(z.minimum(0), z.maximum(64));

export const shapeOf = operation({
  label: "theme.shape",
  input: z.array(z.string()),
  depends: { rounding },
  run: ({ rounding }, { input }) => {
    const plain = input.map((text) => text.replaceAll(/--.*$/gm, ""));
    const [radius, power] = [/\brounding\s*=\s*([\d.]+)/, /\brounding_power\s*=\s*([\d.]+)/].map(
      (pattern) =>
        plain
          .map((text) => setting.safeParse(pattern.exec(text)?.[1]))
          .find((value) => value.success)?.data,
    );
    return { radius: radius ?? rounding.radius, power: power ?? rounding.power };
  },
});

const squircleScale = tag<number>({ label: "theme.squircleScale", default: 1.7 });

export const sheetOf = operation({
  label: "theme.sheet",
  input: z.object({
    colors: z.string(),
    shape: z.object({ radius: z.number(), power: z.number() }),
  }),
  depends: { colorsOf, squircleScale },
  run: ({ colorsOf, squircleScale }, { input }) => {
    const c = colorsOf.run({ input: input.colors });
    if (c === null) return null;

    const corner = input.shape.power > 2 ? "squircle" : "round";

    return `:root{color-scheme:${c.mode};--bg:${c.background};--bg-2:${c.dark_background};--bg-3:${c.darker_background};--bg-up:${c.lighter_background};--fg:${c.foreground};--fg-2:${c.bright_foreground};--dim:${c.dark_foreground};--muted:${c.muted};--accent:${c.accent};--sel:${c.selection};--warm:${c.bright_red};--line:color-mix(in srgb,${c.foreground} 14%,transparent);--red:${c.red};--yellow:${c.yellow};--green:${c.green};--cyan:${c.cyan};--blue:${c.blue};--magenta:${c.magenta};--radius:${input.shape.radius}px;--corner:${corner};--corner-scale:${corner === "squircle" ? squircleScale : 1}}`;
  },
});

const themeDirs = tag<readonly string[]>({
  label: "theme.dirs",
  default: ["/usr/share/omarchy/themes"],
});

const bundled = tag<Readonly<Record<string, { readonly colors: string; readonly hypr: string }>>>({
  label: "theme.bundled",
  default: {},
});

const fileOf = operation({
  label: "theme.fileOf",
  input: z.object({ name: z.string().check(z.regex(/^[\w.-]+$/)) }),
  depends: { themeDirs, bundled },
  run: async ({ themeDirs, bundled }, { input }) => {
    for (const dir of themeDirs) {
      const colors = await Bun.file(`${dir}/${input.name}/colors.toml`)
        .text()
        .catch(() => null);
      const hypr = await Bun.file(`${dir}/${input.name}/hyprland.lua`)
        .text()
        .catch(() => "");
      if (colors !== null) return { colors, hypr };
    }
    return Object.hasOwn(bundled, input.name) ? (bundled[input.name] ?? null) : null;
  },
});

const swatchOf = operation({
  label: "theme.swatch",
  input: z.object({ name: z.string(), colors: z.string(), hypr: z.string() }),
  depends: { colorsOf, sheetOf, shapeOf },
  run: ({ colorsOf, sheetOf, shapeOf }, { input }): Swatch | null => {
    const c = colorsOf.run({ input: input.colors });
    const shape = shapeOf.run({ input: [input.hypr] });
    const sheet = sheetOf.run({ input: { colors: input.colors, shape } });
    if (c === null || sheet === null) return null;

    return {
      name: input.name,
      title: input.name.replaceAll(/[-_]/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()),
      mode: c.mode,
      bg: c.background,
      fg: c.foreground,
      accent: c.accent,
      warm: c.bright_red,
      vars: sheet.slice(sheet.indexOf("{") + 1, -1),
    };
  },
});

export const loadThemes = operation({
  label: "theme.list.load",
  input: z.object({}),
  depends: { themeDirs, bundled, fileOf, swatchOf },
  run: async ({ themeDirs, bundled, fileOf, swatchOf }): Promise<Swatch[]> => {
    const names = new Set<string>(Object.keys(bundled));
    for (const dir of themeDirs) {
      const found = await readdir(dir).catch(() => []);
      for (const name of z.array(z.string()).parse(found)) names.add(name);
    }

    const out: Swatch[] = [];
    for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
      const found = /^[\w.-]+$/.test(name) ? await fileOf.run({ input: { name } }) : null;
      const swatch = found && swatchOf.run({ input: { name, ...found } });
      if (swatch) out.push(swatch);
    }
    return out;
  },
});

export const loadSheet = operation({
  label: "theme.sheet.load",
  input: z.object({ name: z.string() }),
  depends: { fileOf, sheetOf, shapeOf, looknfeel },
  run: async ({ fileOf, sheetOf, shapeOf, looknfeel }, { input }) => {
    const found = /^[\w.-]+$/.test(input.name) ? await fileOf.run({ input }) : null;
    const own = await Bun.file(looknfeel)
      .text()
      .catch(() => "");
    const shape = shapeOf.run({ input: found ? [found.hypr, own] : [] });
    const css = found === null ? null : sheetOf.run({ input: { colors: found.colors, shape } });
    return css === null ? [] : [{ name: input.name, css }];
  },
});

export const themeLoads = { themes: loadThemes, fonts: loadFonts } as const;

const desktopSheet = operation({
  label: "theme.desktop",
  depends: { file: colorsFile, sheetOf, shapeOf, looknfeel },
  run: async ({ file, sheetOf, shapeOf, looknfeel }) => {
    const [colors = "", hypr = "", own = ""] = await Promise.all(
      [file, file.replace(/colors\.toml$/, "hyprland.lua"), looknfeel].map((path) =>
        Bun.file(path)
          .text()
          .catch(() => ""),
      ),
    );
    return sheetOf.run({ input: { colors, shape: shapeOf.run({ input: [hypr, own] }) } });
  },
});

export const refreshTheme = operation({
  label: "theme.refresh",
  depends: {
    css: themeCss.atScope.controller,
    choice: themeChoice.atScope.controller,
    loadSheet,
    desktopSheet,
  },
  run: async ({ css, choice, loadSheet, desktopSheet }) => {
    const name = choice.get();
    const [picked] = name === "desktop" ? [] : await loadSheet.run({ input: { name } });
    const sheet = picked ? picked.css : await desktopSheet.run();
    if (sheet !== null && sheet !== css.get()) css.set(sheet);
  },
});

const choiceFile = tag<string>({ label: "theme.choiceFile", default: "" });

export const chooseTheme = operation({
  label: "theme.choose.do",
  input: themeApi["theme.choose"].input,
  depends: {
    choice: themeChoice.atScope.controller,
    choiceFile,
    loadSheet,
    refreshTheme,
  },
  run: async ({ choice, choiceFile, loadSheet, refreshTheme }, { input }) => {
    const known = input.name === "desktop" || (await loadSheet.run({ input })).length > 0;
    if (!known) return { kind: "unknown" as const, name: input.name };

    choice.set(input.name);
    if (choiceFile) await Bun.write(choiceFile, input.name);
    await refreshTheme.run();
    return { kind: "chosen" as const, name: input.name };
  },
});

export const themeOps = { "theme.choose": chooseTheme, "font.choose": chooseFont } as const;

export const themeSheetRoute = operation({
  label: "route.themeSheet",
  depends: { css: themeCss, font: fontCss },
  run: ({ css, font }) =>
    new Response(font ? `${css}\n${font}` : css, {
      headers: { "content-type": "text/css", "cache-control": "no-store" },
    }),
});

const quiet = namespace({ observe: false });

export const themeServer = capsule({
  label: "theme.server",
  config: {
    file: colorsFile.required,
    every,
    dirs: themeDirs,
    bundled,
    looknfeel,
    rounding,
    choiceFile,
  },
  hooks: {
    async start({ config, next, run, closing, load }) {
      await next();
      const saved = config.choiceFile
        ? await Bun.file(config.choiceFile)
            .text()
            .catch(() => "")
        : "";
      const name = z
        .catch(z.string().check(z.trim(), z.regex(/^[\w.-]+$/)), "desktop")
        .parse(saved);
      load(themeChoice, { role: "state", explain: "The theme picked in the app" }).set(name);
      const worker = { role: "worker", explain: "Reads the theme file when it changes" } as const;
      await run(refreshTheme, { ns: quiet }, worker);

      const timer = setInterval(() => void run(refreshTheme, { ns: quiet }, worker), config.every);
      closing.addEventListener("abort", () => clearInterval(timer));
    },
  },
});
