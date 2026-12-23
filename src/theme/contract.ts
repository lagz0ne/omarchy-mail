import { data, remoteData, rpc } from "@tinkered/core";
import { z } from "zod/mini";

export const themeCss = data({ label: "theme.css", initial: "" });

const swatch = z.object({
  name: z.string(),
  title: z.string(),
  mode: z.enum(["dark", "light"]),
  bg: z.string(),
  fg: z.string(),
  accent: z.string(),
  warm: z.string(),
  vars: z.string(),
});

export type Swatch = z.infer<typeof swatch>;

export const themes = data({
  label: "theme.list",
  mode: "keyed",
  parse: swatch,
  key: (t) => ({ name: t.name }),
});

export const themeChoice = data({ label: "theme.choice", initial: "desktop" });

export const fontCss = data({ label: "font.css", initial: "" });

export const fontChoice = data({ label: "font.choice", initial: "system" });

const fontRow = z.object({ name: z.string(), family: z.string(), note: z.string() });

export type FontRow = z.infer<typeof fontRow>;

export const fonts = data({
  label: "font.list",
  mode: "keyed",
  parse: fontRow,
  key: (f) => ({ name: f.name }),
});

export const themeBoard = remoteData({ themeCss, themes, themeChoice, fontCss, fontChoice, fonts });

export const themeApi = rpc({
  "theme.choose": {
    input: z.object({ name: z.string().check(z.regex(/^[\w.-]+$/)) }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("chosen"), name: z.string() }),
      z.object({ kind: z.literal("unknown"), name: z.string() }),
    ]),
  },
  "font.choose": {
    input: z.object({ name: z.string().check(z.regex(/^[\w-]+$/)) }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("chosen"), name: z.string() }),
      z.object({ kind: z.literal("unknown"), name: z.string() }),
      z.object({ kind: z.literal("unreachable"), name: z.string() }),
    ]),
  },
});
