import { data, operation, resource } from "@tinkered/core";
import { z } from "zod/mini";

import { themeBoard } from "@/theme/contract";
import { look as seen } from "@/ui";

const share = z.object({ hex: z.string(), share: z.number(), under: z.string() });

const labOf = operation({
  label: "look.lab",
  input: z.string(),
  run: (_, { input: hex }) => {
    const full = hex.length === 4 ? hex.replaceAll(/[0-9a-f]/gi, "$&$&") : hex;
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
      const c = parseInt(full.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  },
});

const mixOf = operation({
  label: "look.mix",
  input: share,
  depends: { labOf },
  run: ({ labOf }, { input }) => {
    const over = labOf.run({ input: input.hex });
    const under = labOf.run({ input: input.under });
    const [l = 0, a = 0, b = 0] = over.map(
      (v, i) => v * input.share + (under[i] ?? 0) * (1 - input.share),
    );
    return { l, a, b };
  },
});

const cssOf = operation({
  label: "look.css",
  input: z.extend(share, { alpha: z.number() }),
  depends: { mixOf },
  run: ({ mixOf }, { input }) => {
    const { alpha, ...mix } = input;
    const { l, a, b } = mixOf.run({ input: mix });
    return `oklab(${l.toFixed(4)} ${a.toFixed(4)} ${b.toFixed(4)} / ${alpha})`;
  },
});

const mix = operation({
  label: "look.blend",
  input: z.tuple([z.string(), z.number(), z.string()]),
  depends: { cssOf },
  run: ({ cssOf }, { input: [hex, share, under] }) =>
    cssOf.run({ input: { hex, share, under, alpha: 1 } }),
});

const veil = operation({
  label: "look.veil",
  input: z.tuple([z.string(), z.number()]),
  depends: { cssOf },
  run: ({ cssOf }, { input: [hex, alpha] }) =>
    cssOf.run({ input: { hex, share: 1, under: hex, alpha } }),
});

const drop = operation({
  label: "look.drop",
  input: z.object({
    shade: share,
    fall: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  }),
  depends: { cssOf },
  run: ({ cssOf }, { input }) => {
    const [offsetY, blurRadius, spreadRadius, alpha] = input.fall;
    const color = cssOf.run({ input: { ...input.shade, alpha } });
    return { offsetX: 0, offsetY, blurRadius, spreadRadius, color };
  },
});

export const hexOf = operation({
  label: "look.hex",
  input: z.object({ l: z.number(), c: z.number(), h: z.number() }),
  run: (_, { input }) => {
    const { l, c, h } = input;
    const [a, b] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];

    const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return `#${[
      4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
      -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
      -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
    ]
      .map((v) => Math.min(1, Math.max(0, v)))
      .map((v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
      .map((v) =>
        Math.round(255 * v)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  },
});

const base = {
  bg: "#101315",
  "bg-2": "#0c0e10",
  "bg-3": "#080a0b",
  "bg-up": "#101315",
  fg: "#cacccc",
  accent: "#798186",
  warm: "#de6145",
  blue: "#798186",
  cyan: "#798186",
  green: "#798186",
  magenta: "#798186",
  red: "#de6145",
  yellow: "#d6b370",
};

const familyOf = operation({
  label: "look.family",
  input: z.object({ fontText: z.string(), families: z.record(z.string(), z.string()) }),
  run: (_, { input: { fontText, families } }) => {
    const family = /--font:\s*"?([^",;}]+)/.exec(fontText)?.[1]?.trim() ?? "Nimbus Sans";
    return families[family] ?? family;
  },
});

const dress = operation({
  label: "look.dress",
  input: z.object({
    text: z.string(),
    fontText: z.string(),
    families: z.record(z.string(), z.string()),
  }),
  depends: { mix, veil, drop, familyOf },
  run: ({ mix, veil, drop, familyOf }, { input: { text, fontText, families } }) => {
    const own = Object.fromEntries(
      [...text.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,8})/gi)].map(([, name = "", hex = ""]) => [
        name,
        hex,
      ]),
    );
    const c = { ...base, ...own };
    const light = /color-scheme:\s*light/.test(text);
    const radius = Number(/--radius:\s*([\d.]+)px/.exec(text)?.[1] ?? 14);
    const shade = light
      ? { hex: c.fg, share: 0.3, under: c.bg }
      : { hex: c["bg-3"], share: 1, under: c.bg };
    const flat = { offsetX: 0, offsetY: 0, blurRadius: 0, spreadRadius: 0.5 };
    const hair = veil.run({ input: [c.fg, 0.11] });
    const family = familyOf.run({ input: { fontText, families } });

    const veil1 = veil.run({ input: [c.fg, 0.06] });
    const veil2 = veil.run({ input: [c.fg, 0.1] });
    const text2 = mix.run({ input: [c.fg, 0.74, c.bg] });
    const text3 = mix.run({ input: [c.fg, 0.52, c.bg] });
    const warmSoft = veil.run({ input: [c.warm, 0.16] });
    const raised = mix.run({ input: [c.bg, 0.91, c.fg] });
    const up = light
      ? mix.run({ input: [c["bg-up"], 0.55, "#ffffff"] })
      : mix.run({ input: [c["bg-up"], 0.93, c.fg] });
    const hairline = { ...flat, color: hair };
    const lifted = [
      hairline,
      drop.run({ input: { shade, fall: [1, 2, 0, 0.08] } }),
      drop.run({ input: { shade, fall: [6, 16, -4, 0.12] } }),
      drop.run({ input: { shade, fall: [18, 36, -18, 0.18] } }),
    ];
    const float = [
      hairline,
      drop.run({ input: { shade, fall: [4, 6, -4, 0.14] } }),
      drop.run({ input: { shade, fall: [10, 15, -3, 0.3] } }),
      drop.run({ input: { shade, fall: [24, 48, -16, 0.4] } }),
    ];
    const words = { fontSize: 13, lineHeight: 19.5 };
    const surface = mix.run({ input: [c.bg, 0.97, c.fg] });
    const card = [
      hairline,
      drop.run({ input: { shade, fall: [1, 2, 0, 0.1] } }),
      drop.run({ input: { shade, fall: [1, 3, 0, 0.08] } }),
    ];
    const tab = { fontSize: 12, lineHeight: 18, fontWeight: 600 };

    return {
      light,
      flat,
      hairline,
      tint: {
        on: { backgroundColor: veil2, hover: { backgroundColor: veil2 } },
        off: { backgroundColor: "transparent", hover: { backgroundColor: veil1 } },
      },
      key: {
        hot: {
          ink: c.bg,
          back: c.warm,
          hover: mix.run({ input: [c.warm, 0.85, c.fg] }),
          weight: 600,
        },
        on: { ink: c.warm, back: warmSoft, hover: veil2, weight: 600 },
        off: { ink: text2, back: raised, hover: veil2, weight: 600 },
        quiet: { ink: text2, back: "transparent", hover: veil1, weight: 500 },
      },
      ink: {
        on: { icon: c.warm, text: c.fg, tail: c.fg },
        dim: { icon: text3, text: text3, tail: text3 },
        off: { icon: c.accent, text: text2, tail: c.fg },
      },
      words: {
        unread: { ...words, color: c.fg, fontWeight: 700 },
        read: { ...words, color: text2, fontWeight: 400 },
      },
      seat: {
        docked: { margin: 0, back: raised, shadow: float, rows: { min: 10, max: 18 } },
        inline: { margin: 12, back: up, shadow: lifted, rows: { min: 6, max: 10 } },
      },
      font: family,
      hue: {
        inbox: c.blue,
        starred: c.yellow,
        important: c.yellow,
        sent: c.cyan,
        drafts: c.magenta,
        spam: c.red,
        trash: text3,
        archive: c.green,
        label: text3,
      },
      fg: c.fg,
      bg: c.bg,
      accent: c.accent,
      warm: c.warm,
      canvas: mix.run({ input: [c["bg-3"], 0.85, c.bg] }),
      pane: mix.run({ input: [c["bg-2"], 0.8, c.bg] }),
      surface,
      surfaceOff: veil.run({ input: [c.bg, 0] }),
      segment: {
        on: { box: { backgroundColor: surface, boxShadow: card }, text: { ...tab, color: c.fg } },
        off: { box: {}, text: { ...tab, color: text2, hover: { color: c.fg } } },
      },
      up,
      raised,
      raisedMore: mix.run({ input: [c.bg, 0.85, c.fg] }),
      text2,
      text3,
      veil1,
      veil2,
      edge: veil.run({ input: [c.fg, 0.09] }),
      soft: veil.run({ input: [c.fg, 0.05] }),
      hair,
      warmSoft,
      dim: mix.run({ input: [c.accent, 0.4, c.bg] }),
      warmLine: veil.run({ input: [c.warm, 0.6] }),
      warmUp: mix.run({ input: [c.warm, 0.85, c.fg] }),
      shut: "transparent",
      card,
      lifted,
      float,
      inner: { ...flat, color: veil.run({ input: [c.fg, 0.05] }), inset: true },
      r: {
        xl: radius,
        lg: radius * 0.8,
        md: radius * 0.62,
        sm: radius * 0.45,
        ctl: Math.min(radius * 0.62, 8),
        face: Math.min(radius * 0.3, 4),
      },
    };
  },
});

export const families = data<Readonly<Record<string, string>>>({
  label: "native.families",
  initial: {},
});

export const looks = resource({
  label: "native.look",
  config: {},
  depends: () => ({ text: themeBoard.themeCss, font: themeBoard.fontCss, families, dress }),
  factory: ({ text, font, families, dress }) =>
    dress.run({ input: { text: text.get(), fontText: font.get(), families } }),
});

export const tried = resource({
  label: "native.tried",
  config: {},
  depends: () => ({
    text: themeBoard.themeCss,
    font: themeBoard.fontCss,
    themes: themeBoard.themes.where({}),
    fonts: themeBoard.fonts.where({}),
    seen,
    families,
    dress,
  }),
  factory: ({ text, font, themes, fonts, seen, families, dress }) => {
    const theme = themes.get().find((t) => t.name === seen.theme);
    const face = fonts.get().find((f) => f.name === seen.font);
    const themed = theme ? `${theme.vars};color-scheme:${theme.mode}` : text.get();
    const fontText = face ? `--font:"${face.family}"` : font.get();
    return dress.run({ input: { text: themed, fontText, families } });
  },
});

export const clip = {
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
  overflow: "hidden",
  minWidth: 0,
} as const;

export const row = { display: "flex", alignItems: "center" } as const;

export const column = { display: "flex", flexDirection: "column" } as const;
