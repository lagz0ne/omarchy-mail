import { useData } from "@tinkered/react";

import { themeBoard } from "@/theme/contract";

type Lab = readonly [number, number, number];

const lab = (hex: string): Lab => {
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
};

const css = ([l, a, b]: Lab, alpha = 1) =>
  `oklab(${l.toFixed(4)} ${a.toFixed(4)} ${b.toFixed(4)} / ${alpha})`;

const blend = (a: Lab, share: number, b: Lab): Lab => [
  a[0] * share + b[0] * (1 - share),
  a[1] * share + b[1] * (1 - share),
  a[2] * share + b[2] * (1 - share),
];

export const hexOf = (l: number, c: number, h: number) => {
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
};

const base = {
  bg: "#101315",
  "bg-2": "#0c0e10",
  "bg-3": "#080a0b",
  "bg-up": "#101315",
  fg: "#cacccc",
  accent: "#798186",
  warm: "#de6145",
};

const lookOf = (text: string, fontText: string) => {
  const own = Object.fromEntries(
    [...text.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,8})/gi)].map(([, name, hex]) => [name, hex]),
  );
  const c = { ...base, ...own };
  const light = /color-scheme:\s*light/.test(text);
  const radius = Number(/--radius:\s*([\d.]+)px/.exec(text)?.[1] ?? 14);
  const fg = lab(c.fg);
  const bg = lab(c.bg);
  const mix = (a: string, share: number, b: string) => css(blend(lab(a), share, lab(b)));
  const veil = (hex: string, alpha: number) => css(lab(hex), alpha);
  const shadeOf = light ? blend(fg, 0.3, bg) : lab(c["bg-3"]);
  const ring = (color: string, width = 0.5) => ({
    offsetX: 0,
    offsetY: 0,
    blurRadius: 0,
    spreadRadius: width,
    color,
  });
  const drop = (y: number, blur: number, spread: number, alpha: number) => ({
    offsetX: 0,
    offsetY: y,
    blurRadius: blur,
    spreadRadius: spread,
    color: css(shadeOf, alpha),
  });
  const hair = veil(c.fg, 0.11);
  const family = /--font:\s*"?([^",;}]+)/.exec(fontText)?.[1]?.trim() ?? "Nimbus Sans";

  return {
    light,
    font: family,
    fg: c.fg,
    bg: c.bg,
    accent: c.accent,
    warm: c.warm,
    canvas: mix(c["bg-3"], 0.85, c.bg),
    pane: mix(c["bg-2"], 0.8, c.bg),
    surface: mix(c.bg, 0.97, c.fg),
    up: light ? mix(c["bg-up"], 0.55, "#ffffff") : mix(c["bg-up"], 0.93, c.fg),
    raised: mix(c.bg, 0.91, c.fg),
    raisedMore: mix(c.bg, 0.85, c.fg),
    text2: mix(c.fg, 0.74, c.bg),
    text3: mix(c.fg, 0.52, c.bg),
    veil1: veil(c.fg, 0.06),
    veil2: veil(c.fg, 0.1),
    edge: veil(c.fg, 0.09),
    soft: veil(c.fg, 0.05),
    hair,
    warmSoft: veil(c.warm, 0.16),
    warmUp: mix(c.warm, 0.85, c.fg),
    shut: "transparent",
    card: [ring(hair), drop(1, 2, 0, 0.1), drop(1, 3, 0, 0.08)],
    lifted: [ring(hair), drop(1, 2, 0, 0.08), drop(6, 16, -4, 0.12), drop(18, 36, -18, 0.18)],
    float: [ring(hair), drop(4, 6, -4, 0.14), drop(10, 15, -3, 0.3), drop(24, 48, -16, 0.4)],
    inner: { ...ring(veil(c.fg, 0.05)), inset: true },
    ring,
    r: {
      xl: radius,
      lg: radius * 0.8,
      md: radius * 0.62,
      sm: radius * 0.45,
      ctl: Math.min(radius * 0.62, 8),
      face: Math.min(radius * 0.3, 4),
    },
  };
};

export type Look = ReturnType<typeof lookOf>;

const seen = new Map<string, Look>();

export const useLook = (): Look => {
  const text = useData(themeBoard.themeCss);
  const font = useData(themeBoard.fontCss);
  const key = `${text}\n${font}`;
  const known = seen.get(key);
  if (known) return known;

  const look = lookOf(text, font);
  seen.set(key, look);
  return look;
};

export const tint = (look: Look, on = false) => {
  const back = on ? look.veil2 : look.shut;
  return { backgroundColor: back, hover: { backgroundColor: on ? look.veil2 : look.veil1 } };
};

export const clip = {
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
  overflow: "hidden",
  minWidth: 0,
} as const;

export const row = { display: "flex", alignItems: "center" } as const;

export const column = { display: "flex", flexDirection: "column" } as const;
