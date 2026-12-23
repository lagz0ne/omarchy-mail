import { operation, tag } from "@tinkered/core";
import PostalMime from "postal-mime";
import sanitize from "sanitize-html";
import { z } from "zod/mini";

import { origin, signer } from "./config.server";
import type { Attachment } from "./contract";
import { checkShape } from "./net.server";

const tags = tag<string[]>({
  label: "render.tags",
  default: [
    ...sanitize.defaults.allowedTags,
    "img",
    "style",
    "font",
    "center",
    "u",
    "s",
    "small",
    "big",
    "hr",
    "colgroup",
    "col",
  ],
});

const layout = tag<string[]>({
  label: "render.layout",
  default: [
    "style",
    "class",
    "id",
    "align",
    "valign",
    "width",
    "height",
    "bgcolor",
    "background",
    "border",
    "cellpadding",
    "cellspacing",
    "color",
    "face",
    "size",
    "dir",
    "lang",
    "title",
    "colspan",
    "rowspan",
  ],
});

const base = tag<string>({
  label: "render.base",
  default: `html{background:#fff}body{margin:0;padding:28px 32px 84px;color:#16191b;background:#fff;
font:15px/1.55 "Nimbus Sans","Helvetica Neue",Helvetica,Arial,sans-serif;overflow-wrap:break-word}
img{max-width:100%;height:auto}pre.plain{white-space:pre-wrap;font:inherit;margin:0}
blockquote{margin:0 0 0 .8em;padding-left:.8em;border-left:2px solid #d9d8d2;color:#3a3d40}
a{color:#b64327}
span[data-blocked]{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;
width:96px;height:72px;max-width:100%;vertical-align:middle;overflow:hidden;padding:0 8px;border-radius:3px;
background:#eeede8;color:#9a9c9e;font:11px/1.3 "Nimbus Sans","Helvetica Neue",Helvetica,Arial,sans-serif;
white-space:nowrap;text-overflow:ellipsis}`,
});

const pixel = tag<number>({ label: "render.pixel", default: 2 });

const length = z.pipe(
  z.string().check(z.regex(/^\s*\d+(\.\d+)?(px|%)?\s*$/)),
  z.transform((v) => v.trim().replace(/px$/, "")),
);

const sizeOf = operation({
  label: "render.sizeOf",
  input: z.optional(z.string()),
  run: (_, { input }) => {
    const parsed = length.safeParse(input ?? "");
    if (!parsed.success) return undefined;

    const css = parsed.data.endsWith("%") ? parsed.data : `${parsed.data}px`;
    return { css, px: parsed.data.endsWith("%") ? 0 : Number(parsed.data) };
  },
});

const boxOf = operation({
  label: "render.boxOf",
  input: z.object({ width: z.optional(z.string()), height: z.optional(z.string()) }),
  depends: { pixel, sizeOf },
  run: ({ pixel, sizeOf }, { input }) => {
    const w = sizeOf.run({ input: input.width }) ?? { css: "", px: 0 };
    const h = sizeOf.run({ input: input.height }) ?? { css: "", px: 0 };
    const px = [w.px, h.px].filter((v) => v > 0);
    if (px.some((v) => v <= pixel)) return ["display:none"];

    const tall =
      px.length === 2 ? `aspect-ratio:${w.px}/${h.px};height:auto` : h.css && `height:${h.css}`;
    return [w.css && `width:${w.css}`, tall].filter(Boolean);
  },
});

const placeholder = operation({
  label: "render.placeholder",
  input: z.record(z.string(), z.string()),
  depends: { boxOf },
  run: ({ boxOf }, { input }) => {
    const { src: _dropped, alt = "", style = "", width, height, ...rest } = input;
    const box = boxOf.run({ input: { width, height } });

    return {
      tagName: "span",
      attribs: {
        ...rest,
        ...(alt ? { title: alt } : {}),
        style: [...box, style].filter(Boolean).join(";"),
        "data-blocked": "1",
      },
      text: alt.trim(),
    };
  },
});

export const proxyLink = operation({
  label: "render.proxyLink",
  input: z.string(),
  depends: { origin, signer },
  run: ({ origin, signer }, { input }) => {
    const sig = new Bun.CryptoHasher("sha256", signer).update(input).digest("hex");
    const url = new URL("/api/img", origin);
    url.search = new URLSearchParams({ u: input, s: sig }).toString();
    return url.href;
  },
});

const textPage = operation({
  label: "render.text",
  input: z.string(),
  run: (_, { input }) => {
    const escaped = Bun.escapeHTML(input).replaceAll(
      /https?:\/\/[^\s<>"']+/g,
      (url) => `<a href="${url}">${url}</a>`,
    );
    return `<pre class="plain">${escaped}</pre>`;
  },
});

const parsedMail = z.object({
  messageId: z.catch(z.optional(z.string()), undefined),
  references: z.catch(z.optional(z.string()), undefined),
  subject: z.optional(z.string()),
  from: z.optional(z.unknown()),
  to: z.optional(z.unknown()),
  cc: z.optional(z.unknown()),
  date: z.optional(z.string()),
  html: z.optional(z.string()),
  text: z.optional(z.string()),
  attachments: z._default(
    z.array(
      z.object({
        filename: z.nullish(z.string()),
        mimeType: z._default(z.string(), "application/octet-stream"),
        contentId: z.nullish(z.string()),
        content: z.union([z.string(), z.instanceof(ArrayBuffer), z.instanceof(Uint8Array)]),
      }),
    ),
    [],
  ),
});

export const readMime = operation({
  label: "render.readMime",
  input: z.object({ mime: z.instanceof(Uint8Array) }),
  depends: { checkShape },
  run: async ({ checkShape }, { input, log, raise }) => {
    const raw: unknown = await PostalMime.parse(input.mime).catch((error: unknown) => {
      log.warn("provider.malformed", { source: "mime", issues: [String(error)] });
      return raise("ProviderMalformed", { source: "mime", issues: [String(error)] });
    });
    return parsedMail.parse(
      await checkShape.run({ input: { source: "mime", value: raw, shape: parsedMail } }),
    );
  },
});

const addr = z.object({ name: z._default(z.string(), ""), address: z._default(z.string(), "") });

const people = z.catch(z.array(addr), []);

export const renderMessage = operation({
  label: "render.message",
  input: z.object({ id: z.string(), mime: z.instanceof(Uint8Array), images: z.boolean() }),
  depends: { origin, proxyLink, textPage, tags, layout, base, readMime, placeholder },
  run: async (
    { origin, proxyLink, textPage, tags, layout, base, readMime, placeholder },
    { input },
  ) => {
    const mail = await readMime.run({ input: { mime: input.mime } });
    const at = `${origin}/api/att/${encodeURIComponent(input.id)}`;
    const cids = new Set<string>();
    let remote = 0;
    const body = mail.html ?? textPage.run({ input: mail.text ?? "" });

    const clean = sanitize(body, {
      allowedTags: tags,
      allowVulnerableTags: true,
      allowedAttributes: {
        "*": layout,
        a: ["href", "name", "target", "rel"],
        img: ["src", "alt", ...layout],
        span: ["data-blocked", ...layout],
      },
      allowedSchemes: ["http", "https", "mailto", "tel", "cid", "data"],
      allowedSchemesByTag: { img: ["http", "https", "cid", "data"] },
      parseStyleAttributes: false,
      nonTextTags: ["script", "textarea", "option", "noscript", "title", "head"],
      transformTags: {
        a: (tagName, attribs) => ({
          tagName,
          attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer" },
        }),
        img: (tagName, attribs) => {
          const src = attribs.src ?? "";
          if (src.startsWith("cid:")) {
            const cid = src.slice(4);
            cids.add(cid);
            return {
              tagName,
              attribs: { ...attribs, src: `${at}/cid/${encodeURIComponent(cid)}` },
            };
          }
          if (!/^https?:/i.test(src)) return { tagName, attribs };

          remote++;
          if (input.images) {
            return { tagName, attribs: { ...attribs, src: proxyLink.run({ input: src }) } };
          }
          return placeholder.run({ input: attribs });
        },
      },
    });
    const csp = `default-src 'none'; img-src data: ${origin}; style-src 'unsafe-inline'; font-src data:`;
    const srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>${base}</style></head><body>${clean}</body></html>`;
    const attachments: Attachment[] = mail.attachments.flatMap((a, part) =>
      a.contentId && cids.has(a.contentId.replace(/^<|>$/g, ""))
        ? []
        : [
            {
              part,
              name: a.filename ?? `attachment-${part + 1}`,
              type: a.mimeType,
              size: typeof a.content === "string" ? a.content.length : a.content.byteLength,
            },
          ],
    );
    return {
      subject: mail.subject ?? "",
      from: addr.parse(mail.from ?? {}),
      to: people.parse(mail.to),
      cc: people.parse(mail.cc),
      date: Date.parse(mail.date ?? "") || 0,
      srcdoc,
      remote,
      attachments,
    };
  },
});

export const attachmentOf = operation({
  label: "render.attachment",
  input: z.object({ mime: z.instanceof(Uint8Array), part: z.string() }),
  depends: { readMime },
  run: async ({ readMime }, { input }) => {
    const mail = await readMime.run({ input: { mime: input.mime } });
    const cid = input.part.startsWith("cid/") ? decodeURIComponent(input.part.slice(4)) : undefined;
    const found =
      cid === undefined
        ? mail.attachments[Number(input.part)]
        : mail.attachments.find((a) => a.contentId?.replace(/^<|>$/g, "") === cid);

    if (!found) return null;
    const bytes =
      typeof found.content === "string" ? new TextEncoder().encode(found.content) : found.content;
    return {
      bytes: new Uint8Array(bytes),
      type: found.mimeType,
      name: found.filename ?? "attachment",
    };
  },
});

export const textOf = operation({
  label: "render.textOf",
  input: z.object({ mime: z.instanceof(Uint8Array) }),
  depends: { readMime },
  run: async ({ readMime }, { input }) => {
    const mail = await readMime.run({ input: { mime: input.mime } });
    if (mail.text) return mail.text;

    return (mail.html ?? "")
      .replaceAll(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ")
      .replaceAll(/<[^>]+>/g, " ")
      .replaceAll(/&nbsp;|&#160;/g, " ")
      .replaceAll(/\s+/g, " ")
      .trim();
  },
});

const briefMax = tag<number>({ label: "render.briefMax", default: 420 });

export const briefOf = operation({
  label: "render.brief",
  input: z.object({ mime: z.instanceof(Uint8Array), max: z.optional(z.int().check(z.positive())) }),
  depends: { readMime, briefMax },
  run: async ({ readMime, briefMax }, { input }) => {
    const mail = await readMime.run({ input: { mime: input.mime } });
    const source =
      mail.text ??
      (mail.html ?? "")
        .replaceAll(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, " ")
        .replaceAll(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
        .replaceAll(/<[^>]+>/g, " ")
        .replaceAll(/&nbsp;|&#160;/g, " ")
        .replaceAll(/&amp;/g, "&")
        .replaceAll(/&lt;/g, "<")
        .replaceAll(/&gt;/g, ">")
        .replaceAll(/&#39;|&apos;/g, "'")
        .replaceAll(/&quot;/g, '"');
    const text = source
      .replaceAll(/\[(image|cid)[^\]]*\]/gi, " ")
      .replaceAll(/<?https?:\/\/\S+>?/g, " ")
      .replaceAll(/\u034f|[\u200b-\u200f\u00ad\ufeff]/g, "")
      .split(/\n/)
      .map((line) => line.replaceAll(/\s+/g, " ").trim())
      .filter((line) => line.length > 1 && !/^[-=_*~.\s|]+$/.test(line))
      .join("\n")
      .slice(0, input.max ?? briefMax);
    return {
      subject: mail.subject ?? "",
      from: addr.parse(mail.from ?? {}),
      text,
      files: mail.attachments.filter((a) => !a.contentId).length,
    };
  },
});
