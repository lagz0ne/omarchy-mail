import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { net } from "./net.server";
import { store } from "./store.server";

const freeMail = tag<readonly string[]>({
  label: "face.freeMail",
  default: [
    "gmail.com",
    "googlemail.com",
    "outlook.com",
    "outlook.sg",
    "hotmail.com",
    "live.com",
    "msn.com",
    "yahoo.com",
    "icloud.com",
    "me.com",
    "proton.me",
    "protonmail.com",
    "aol.com",
    "gmx.com",
    "zoho.com",
    "yandex.ru",
    "mail.ru",
  ],
});

const brands = tag<Readonly<Record<string, string>>>({
  label: "face.brands",
  default: { google: "mail.google.com", gmail: "mail.google.com", microsoft: "outlook.live.com" },
});

const secondLevels = tag<readonly string[]>({
  label: "face.secondLevels",
  default: ["com", "co", "net", "org", "gov", "edu", "ac"],
});

const iconTtl = tag<number>({ label: "face.iconTtl", default: 30 * 86_400_000 });

const iconWait = tag<number>({ label: "face.iconWait", default: 4_000 });

const iconMax = tag<number>({ label: "face.iconMax", default: 256_000 });

const palette = tag<readonly number[]>({
  label: "face.hues",
  default: [18, 42, 75, 140, 175, 200, 225, 255, 290, 325, 350],
});

export const orgOf = operation({
  label: "face.org",
  input: z.string(),
  depends: { secondLevels },
  run: ({ secondLevels }, { input }) => {
    const parts = input.toLowerCase().split(".").filter(Boolean);
    const last = parts.at(-1) ?? "";
    const second = parts.at(-2) ?? "";
    const take = last.length === 2 && secondLevels.includes(second) ? 3 : 2;
    return parts.slice(-take).join(".");
  },
});

const hashOf = operation({
  label: "face.hash",
  input: z.string(),
  run: (_, { input }) => {
    let h = 0x811c9dc5;
    for (const ch of input) {
      h ^= ch.codePointAt(0) ?? 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
  },
});

const styleOf = operation({
  label: "face.style",
  input: z.object({ address: z.string(), name: z.string() }),
  depends: { orgOf, hashOf, palette },
  run: ({ orgOf, hashOf, palette }, { input }) => {
    const address = input.address.toLowerCase();
    const at = address.lastIndexOf("@");
    const local = at < 0 ? address : address.slice(0, at);
    const org = orgOf.run({ input: at < 0 ? "" : address.slice(at + 1) });

    const family = hashOf.run({ input: org || address });
    const stream = hashOf.run({ input: local });
    const hue = palette[family % palette.length] ?? 200;
    const letter = (input.name.trim() || local).replace(/^[^\p{L}\p{N}]+/u, "").slice(0, 1);

    return {
      hue,
      tone: hue + ((stream >> 3) % 3) * 22 - 22,
      motif: stream % 6,
      initial: Bun.escapeHTML(letter.toUpperCase() || "?"),
    };
  },
});

export const drawFace = operation({
  label: "face.draw",
  input: z.object({ address: z.string(), name: z.string() }),
  depends: { styleOf },
  run: ({ styleOf }, { input }) => {
    const look = styleOf.run({ input });
    const ink = `oklch(0.42 0.09 ${look.tone})`;
    const ground = `oklch(0.86 0.06 ${look.hue})`;
    const mark = `oklch(0.74 0.1 ${look.tone})`;

    const motifs = [
      `<circle cx="64" cy="64" r="34" fill="${mark}"/>`,
      `<path d="M0 64 64 0v64z" fill="${mark}"/>`,
      `<rect x="0" y="40" width="64" height="24" fill="${mark}"/>`,
      `<circle cx="0" cy="0" r="30" fill="${mark}"/><circle cx="64" cy="64" r="20" fill="${mark}"/>`,
      `<path d="M0 64 32 36l32 28z" fill="${mark}"/>`,
      `<circle cx="32" cy="32" r="27" fill="none" stroke="${mark}" stroke-width="7"/>`,
    ];
    const letter = `<text x="32" y="32" dy=".35em" text-anchor="middle" font-family="Nimbus Sans,Helvetica,Arial,sans-serif" font-weight="700" font-size="28" fill="${ink}">${look.initial}</text>`;

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${ground}"/>${motifs[look.motif] ?? ""}${letter}</svg>`;
  },
});

const iconRow = z.object({ type: z.string(), bytes: z.instanceof(Uint8Array), at: z.number() });

const attrOf = operation({
  label: "face.attr",
  input: z.object({ tag: z.string(), name: z.string() }),
  run: (_, { input }) => {
    const quoted = `\\b${input.name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`;
    const found = new RegExp(quoted, "i").exec(input.tag) ?? [];
    return found[1] ?? found[2] ?? found[3] ?? "";
  },
});

const scoreOf = operation({
  label: "face.score",
  input: z.object({ rel: z.string(), sizes: z.string() }),
  run: (_, { input }) => {
    const size = Number(input.sizes.split("x")[0]) || 0;
    const score = Math.max(size, input.rel.includes("apple") ? 180 : 0) || 32;
    return score > 256 ? 64 : score;
  },
});

const linkOf = operation({
  label: "face.link",
  input: z.object({ tag: z.string(), base: z.string() }),
  depends: { attrOf, scoreOf },
  run: ({ attrOf, scoreOf }, { input }) => {
    const rel = attrOf.run({ input: { tag: input.tag, name: "rel" } }).toLowerCase();
    const href = attrOf.run({ input: { tag: input.tag, name: "href" } });
    const url = URL.canParse(href, input.base) ? new URL(href, input.base).href : "";
    if (!rel.includes("icon") || rel.includes("mask") || !url.startsWith("https:")) return null;

    const sizes = attrOf.run({ input: { tag: input.tag, name: "sizes" } });
    return { href: url, score: scoreOf.run({ input: { rel, sizes } }) };
  },
});

const iconLinks = operation({
  label: "face.iconLinks",
  input: z.object({ html: z.string(), base: z.string() }),
  depends: { linkOf },
  run: ({ linkOf }, { input }) =>
    (input.html.match(/<link\b[^>]*>/gi) ?? [])
      .flatMap((tag) => linkOf.run({ input: { tag, base: input.base } }) ?? [])
      .sort((a, b) => b.score - a.score)
      .map((f) => f.href),
});

const getUrl = operation({
  label: "face.get",
  input: z.string(),
  depends: { net, iconWait },
  run: async ({ net, iconWait }, { input }) =>
    net
      .fetch(
        new Request(input, {
          redirect: "follow",
          signal: AbortSignal.timeout(iconWait),
          headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Mail" },
        }),
      )
      .catch(() => null),
});

const imageAt = operation({
  label: "face.image",
  input: z.string(),
  depends: { getUrl, iconMax },
  run: async ({ getUrl, iconMax }, { input }) => {
    const res = await getUrl.run({ input });
    if (!res?.ok) return null;

    const type = (res.headers.get("content-type") ?? "").split(";")[0] ?? "";
    const bytes = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
    const fits = bytes.byteLength > 64 && bytes.byteLength < iconMax;
    return fits && type.trim().startsWith("image/") ? { type: type.trim(), bytes } : null;
  },
});

const fetchIcon = operation({
  label: "face.fetchIcon",
  input: z.string(),
  depends: { getUrl, iconLinks, imageAt },
  run: async ({ getUrl, iconLinks, imageAt }, { input }) => {
    const home = await getUrl.run({ input: `https://${input}/` });
    const html = home?.ok ? (await home.text().catch(() => "")).slice(0, 200_000) : "";
    const links = iconLinks.run({ input: { html, base: home?.url || `https://${input}/` } });

    for (const url of [...links, `https://${input}/favicon.ico`]) {
      const got = await imageAt.run({ input: url });
      if (got) return got;
    }
    return null;
  },
});

export const iconOf = operation({
  label: "face.icon",
  input: z.string(),
  depends: { db: store, fetchIcon, iconTtl },
  run: async ({ db, fetchIcon, iconTtl }, { input, clock }) => {
    const now = clock.currentTimeMillis();
    const kept = z
      .nullable(iconRow)
      .parse(db.query("select type, bytes, at from icons where domain = $d").get({ $d: input }));
    if (kept && now - kept.at < iconTtl) return kept.type ? kept : null;

    const got = await fetchIcon.run({ input });
    db.query("insert or replace into icons values ($d, $type, $bytes, $at)").run({
      $d: input,
      $type: got?.type ?? "",
      $bytes: got?.bytes ?? new Uint8Array(0),
      $at: now,
    });
    return got;
  },
});

const sitesFor = operation({
  label: "face.sites",
  input: z.object({ address: z.string(), account: z.boolean(), provider: z.string() }),
  depends: { orgOf, freeMail, brands },
  run: ({ orgOf, freeMail, brands }, { input }) => {
    const domain = input.address.slice(input.address.lastIndexOf("@") + 1);
    const free = freeMail.includes(domain) || !domain.includes(".");
    const own = free ? "" : orgOf.run({ input: domain });
    const brand = input.account ? (brands[input.provider] ?? "") : "";

    return [own, brand].filter(Boolean);
  },
});

const faceHeaders = tag<Readonly<Record<string, string>>>({
  label: "face.headers",
  default: {
    "cache-control": "private, max-age=604800",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
  },
});

export const faceRoute = operation({
  label: "route.face",
  input: z.object({
    address: z.string(),
    n: z.optional(z.string()),
    kind: z.optional(z.enum(["sender", "account"])),
    p: z.optional(z.string()),
  }),
  depends: { sitesFor, iconOf, drawFace, faceHeaders },
  run: async ({ sitesFor, iconOf, drawFace, faceHeaders }, { input }) => {
    const address = decodeURIComponent(input.address).toLowerCase();
    const account = input.kind === "account";
    const sites = sitesFor.run({ input: { address, account, provider: input.p ?? "" } });

    for (const site of sites) {
      const icon = await iconOf.run({ input: site });
      if (icon) {
        return new Response(icon.bytes, { headers: { ...faceHeaders, "content-type": icon.type } });
      }
    }
    const svg = drawFace.run({ input: { address, name: input.n ?? "" } });
    return new Response(svg, { headers: { ...faceHeaders, "content-type": "image/svg+xml" } });
  },
});
