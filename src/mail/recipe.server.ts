import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi, mailBoard, type Recipe, recipeShape } from "./contract";
import builtinList from "./recipes.json";
import { readMime } from "./render.server";
import { findMessage, readRaw, store } from "./store.server";

const builtin = tag<readonly Recipe[]>({
  label: "recipe.builtin",
  default: z.object({ recipes: z.array(recipeShape) }).parse(builtinList).recipes,
});

const genericShape = tag<string>({
  label: "recipe.genericShape",
  default: "\\d{3}[ -]\\d{3}|\\d{4,8}|[A-Z0-9]{3,5}-[A-Z0-9]{3,5}",
});

const sampleSize = tag<number>({ label: "recipe.sample", default: 30 });

const stored = z.object({ id: z.string(), body: z.string(), at: z.number() });

const parsedBody = z.pipe(
  z.pipe(
    z.string(),
    z.transform((text, ctx): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        ctx.issues.push({ code: "custom", message: "not JSON", input: text });
        return z.NEVER;
      }
    }),
  ),
  recipeShape,
);

export const loadRecipes = operation({
  label: "recipe.load",
  input: z.object({}),
  depends: { db: store, builtin },
  run: ({ db, builtin }) => {
    const mine = z
      .array(stored)
      .parse(db.query("select id, body, at from recipes order by at desc").all())
      .flatMap((row) => {
        const recipe = parsedBody.safeParse(row.body);
        return recipe.success ? [{ ...recipe.data, source: "mine" as const, at: row.at }] : [];
      });
    const own = new Set(mine.map((r) => r.id));
    const shipped = builtin
      .filter((r) => !own.has(r.id))
      .map((r) => ({ ...r, source: "builtin" as const, at: 0 }));
    return [...mine, ...shipped];
  },
});

export const senderFits = operation({
  label: "recipe.senderFits",
  input: z.object({ from: z.array(z.string()), address: z.string() }),
  run: (_, { input }) => {
    const address = input.address.trim().toLowerCase();
    const domain = address.split("@").at(-1) ?? "";
    return input.from.some((f) =>
      f.includes("@") ? f === address : domain === f || domain.endsWith(`.${f}`),
    );
  },
});

export const anchorsOf = operation({
  label: "route.anchors",
  input: z.string(),
  run: (_, { input }) =>
    [...input.matchAll(/<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => ({
      url: (a[2] ?? "").replaceAll("&amp;", "&").trim(),
      text: (a[3] ?? "")
        .replaceAll(/<[^>]+>/g, " ")
        .replaceAll(/&nbsp;|&#160;/g, " ")
        .replaceAll(/\s+/g, " ")
        .trim(),
    })),
});

export const plainOf = operation({
  label: "route.plain",
  input: z.string(),
  run: (_, { input }) =>
    input
      .replaceAll(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, " ")
      .replaceAll(/<br\s*\/?>|<\/(p|div|tr|td|li|h\d)>/gi, "\n")
      .replaceAll(/<[^>]+>/g, " ")
      .replaceAll(/&nbsp;|&#160;/g, " "),
});

const sender = z.catch(z.object({ address: z.string() }), { address: "" });

export const mailParts = operation({
  label: "recipe.mailParts",
  input: z.object({ mime: z.instanceof(Uint8Array) }),
  depends: { readMime, plainOf },
  run: async ({ readMime, plainOf }, { input }) => {
    const mail = await readMime.run({ input: { mime: input.mime } });
    const html = mail.html ?? "";
    return {
      from: sender.parse(mail.from).address.toLowerCase(),
      subject: mail.subject ?? "",
      text: mail.text ?? plainOf.run({ input: html }),
      html,
    };
  },
});

const parts = z.object({
  from: z.string(),
  subject: z.string(),
  text: z.string(),
  html: z.string(),
});

const shapeRegex = operation({
  label: "recipe.shapeRegex",
  input: z.string(),
  run: (_, { input }) => {
    try {
      new RegExp(input, "u");
      return new RegExp(`(?<![\\p{L}\\p{N}])(?:${input})(?![\\p{L}\\p{N}])`, "u");
    } catch {
      return null;
    }
  },
});

const pieceAfter = operation({
  label: "recipe.pieceAfter",
  input: z.object({ after: z.string(), hay: z.string() }),
  run: (_, { input }) => {
    const hay = input.hay.slice(0, 20_000);
    if (!input.after) return hay;

    const at = hay.toLowerCase().indexOf(input.after.toLowerCase());
    const from = at + input.after.length;
    return at < 0 ? null : hay.slice(from, from + 300);
  },
});

export const codeBy = operation({
  label: "recipe.code",
  input: z.object({ recipe: recipeShape, subject: z.string(), text: z.string() }),
  depends: { genericShape, shapeRegex, pieceAfter },
  run: ({ genericShape, shapeRegex, pieceAfter }, { input }) => {
    const { after, pattern } = input.recipe;
    const piece = pieceAfter.run({ input: { after, hay: `${input.subject}\n${input.text}` } });
    if (piece === null) return "";

    const shape = shapeRegex.run({ input: pattern || genericShape });
    const value = shape?.exec(piece)?.[0] ?? "";
    return /^[\d -]+$/.test(value) ? value.replaceAll(/[ -]/g, "") : value;
  },
});

export const linkBy = operation({
  label: "recipe.link",
  input: z.object({ recipe: recipeShape, html: z.string() }),
  depends: { anchorsOf },
  run: ({ anchorsOf }, { input }) => {
    const { host: hosts, text } = input.recipe;
    const found = anchorsOf
      .run({ input: input.html })
      .map((a) => ({ ...a, parsed: URL.parse(a.url) }))
      .find((a) => {
        const host = a.parsed?.hostname.toLowerCase() ?? "";
        const site = hosts.length === 0 || hosts.some((h) => host === h || host.endsWith(`.${h}`));
        const words = text === "" || a.text.toLowerCase().includes(text.toLowerCase());
        return a.parsed?.protocol === "https:" && site && words;
      });
    if (!found?.parsed) return null;

    return { url: found.parsed.href, host: found.parsed.hostname.toLowerCase(), text: found.text };
  },
});

export const recipesFor = operation({
  label: "recipe.for",
  input: z.object({ from: z.string(), subject: z.string() }),
  depends: { loadRecipes, senderFits },
  run: ({ loadRecipes, senderFits }, { input }) => {
    const subject = input.subject.toLowerCase();
    return loadRecipes
      .run({ input: {} })
      .filter((r) => senderFits.run({ input: { from: r.from, address: input.from } }))
      .filter((r) => r.subject === "" || subject.includes(r.subject.toLowerCase()))
      .toSorted((a, b) => Number(b.subject !== "") - Number(a.subject !== ""));
  },
});

export const recipeFinds = operation({
  label: "recipe.finds",
  input: parts,
  depends: { recipesFor, codeBy, linkBy },
  run: ({ recipesFor, codeBy, linkBy }, { input }) => {
    const fits = recipesFor.run({ input: { from: input.from, subject: input.subject } });
    const silent = fits.some((r) => r.kind === "none");
    const codes = silent ? [] : fits.filter((r) => r.kind === "code");
    const links = silent ? [] : fits.filter((r) => r.kind === "link");

    const code = codes
      .map((recipe) => ({ value: codeBy.run({ input: { ...input, recipe } }), by: recipe.name }))
      .find((c) => c.value !== "");
    const link = links
      .map((recipe) => ({
        found: linkBy.run({ input: { recipe, html: input.html } }),
        by: recipe.name,
      }))
      .find((l) => l.found !== null);
    return {
      code: code ?? { value: "", by: "" },
      codeSet: silent || codes.length > 0,
      link: link ?? { found: null, by: "" },
      linkSet: silent || links.length > 0,
    };
  },
});

export const shapeOf = operation({
  label: "recipe.shapeOf",
  input: z.string(),
  run: (_, { input }) =>
    input
      .trim()
      .split(/[ -]+/)
      .filter(Boolean)
      .map((group) => {
        const n = group.length;
        if (/^\d+$/.test(group)) return `\\d{${n}}`;
        if (/^[A-Z]+$/.test(group)) return `[A-Z]{${n}}`;
        return /^[a-z]+$/.test(group) ? `[a-z]{${n}}` : `[A-Za-z0-9]{${n}}`;
      })
      .join("[ -]?"),
});

export const labelOf = operation({
  label: "recipe.labelOf",
  input: z.string(),
  run: (_, { input }) => {
    const line = input
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /\p{L}/u.test(l))
      .at(-1);
    const words = (line ?? "").replaceAll(/[\s:：\-–—.,;!?]+$/gu, "").split(/\s+/);
    return words.slice(-3).join(" ").toLowerCase();
  },
});

export const subjectCue = operation({
  label: "recipe.subjectCue",
  input: z.object({ subject: z.string(), value: z.string() }),
  run: (_, { input }) => {
    const plain = input.value ? input.subject.replaceAll(input.value, " ") : input.subject;
    return (plain.split(/\d/)[0] ?? "")
      .replaceAll(/\s+/g, " ")
      .replaceAll(/^[\s:\-–—.,;!?]+|[\s:\-–—.,;!?#(]+$/gu, "")
      .toLowerCase()
      .slice(0, 120);
  },
});

const linkDraft = operation({
  label: "recipe.linkDraft",
  input: z.object({ domain: z.string(), url: z.string(), text: z.string() }),
  run: (_, { input }) => {
    const text = input.text.trim();
    return {
      id: `mine.${input.domain}.link`,
      name: `${input.domain} sign-in link`,
      kind: "link" as const,
      host: [URL.parse(input.url)?.hostname.toLowerCase() ?? ""],
      text: text.length <= 40 ? text.toLowerCase() : "",
    };
  },
});

export const draftRecipe = operation({
  label: "recipe.draft.do",
  input: mailApi["recipe.draft"].input,
  depends: { findMessage, readRaw, shapeOf, labelOf, linkDraft, subjectCue },
  run: ({ findMessage, readRaw, shapeOf, labelOf, linkDraft, subjectCue }, { input }) => {
    const at = input.id.indexOf(":");
    const key = { account: input.id.slice(0, at), pid: input.id.slice(at + 1) };
    const found = at > 0 ? findMessage.run({ input: key }) : null;
    if (!found || !readRaw.run({ input: key })) return { kind: "gone" as const, id: input.id };

    const domain = found.from_addr.toLowerCase().split("@").at(-1) ?? "";
    const value = input.pick.kind === "code" ? input.pick.value : "";
    const subject = subjectCue.run({ input: { subject: found.subject, value } });
    const base = { from: [domain], subject, host: [], text: "", after: "", pattern: "" };
    const pick = input.pick;
    if (pick.kind === "link") {
      const recipe = linkDraft.run({ input: { domain, url: pick.url, text: pick.text } });
      return { kind: "draft" as const, recipe: { ...base, ...recipe } };
    }

    const recipe = { ...base, id: `mine.${domain}.code`, name: `${domain} code` };
    const after = labelOf.run({ input: pick.before });
    const pattern = shapeOf.run({ input: pick.value });
    return { kind: "draft" as const, recipe: { ...recipe, kind: "code" as const, after, pattern } };
  },
});

const sampled = z.object({
  account: z.string(),
  pid: z.string(),
  subject: z.string(),
  date: z.number(),
  from_addr: z.string(),
  mime: z.instanceof(Uint8Array),
});

export const sampleOf = operation({
  label: "recipe.sample",
  input: z.object({ from: z.array(z.string()), subject: z.string() }),
  depends: { db: store, senderFits, sampleSize },
  run: ({ db, senderFits, sampleSize }, { input }) => {
    const query = db.query(
      `select m.account, m.pid, m.subject, m.date, m.from_addr, r.mime from messages m
       join raws r on r.account = m.account and r.pid = m.pid
       where lower(m.from_addr) like $like group by m.account, m.pid
       order by m.date desc limit 500`,
    );
    const seen = new Set<string>();
    return input.from
      .flatMap((f) => z.array(sampled).parse(query.all({ $like: `%${f.replace(/^@/, "")}` })))
      .filter((m) => senderFits.run({ input: { from: input.from, address: m.from_addr } }))
      .filter((m) => m.subject.toLowerCase().includes(input.subject.toLowerCase()))
      .filter((m) => !seen.has(`${m.account}:${m.pid}`) && seen.add(`${m.account}:${m.pid}`))
      .toSorted((a, b) => b.date - a.date)
      .slice(0, sampleSize);
  },
});

export const tryRecipe = operation({
  label: "recipe.try.do",
  input: mailApi["recipe.try"].input,
  depends: { sampleOf, mailParts, codeBy, linkBy },
  run: async ({ sampleOf, mailParts, codeBy, linkBy }, { input: recipe }) => {
    const rows = await Promise.all(
      sampleOf.run({ input: { from: recipe.from, subject: recipe.subject } }).map(async (m) => {
        const mail = await mailParts.run({ input: { mime: m.mime } }).catch(() => null);
        const value = !mail
          ? ""
          : recipe.kind === "none"
            ? "silenced"
            : recipe.kind === "code"
              ? codeBy.run({ input: { recipe, subject: mail.subject, text: mail.text } })
              : (linkBy.run({ input: { recipe, html: mail.html } })?.url ?? "");
        return { id: `${m.account}:${m.pid}`, subject: m.subject, date: m.date, value };
      }),
    );
    const matched = rows.filter((r) => r.value !== "").length;
    return { kind: "tried" as const, total: rows.length, matched, rows };
  },
});

const putRecipe = operation({
  label: "recipe.put",
  input: z.object({ recipe: recipeShape, at: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query("insert or replace into recipes values ($id, $body, $at)").run({
      $id: input.recipe.id,
      $body: JSON.stringify(input.recipe),
      $at: input.at,
    });
    return input.recipe.id;
  },
});

export const saveRecipe = operation({
  label: "recipe.save.do",
  input: mailApi["recipe.save"].input,
  depends: { putRecipe, invalidate: mailBoard.invalidate },
  run: async ({ putRecipe, invalidate }, { input, clock }) => {
    const id = putRecipe.run({ input: { recipe: input, at: clock.currentTimeMillis() } });
    await invalidate.run({ input: { recipes: {} } });
    return { kind: "saved" as const, id };
  },
});

export const dropRecipe = operation({
  label: "recipe.drop.do",
  input: mailApi["recipe.drop"].input,
  depends: { db: store, invalidate: mailBoard.invalidate },
  run: async ({ db, invalidate }, { input }) => {
    const gone = db.query("delete from recipes where id = $id").run({ $id: input.id });
    if (gone.changes === 0) return { kind: "gone" as const, id: input.id };

    await invalidate.run({ input: { recipes: {} } });
    return { kind: "dropped" as const };
  },
});

const importShape = z.pipe(
  z.pipe(
    z.string(),
    z.transform((text, ctx): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        ctx.issues.push({ code: "custom", message: "not JSON", input: text });
        return z.NEVER;
      }
    }),
  ),
  z.union([
    z.array(z.unknown()),
    z.pipe(
      z.object({ recipes: z.array(z.unknown()) }),
      z.transform((list) => list.recipes),
    ),
  ]),
);

export const importRecipes = operation({
  label: "recipe.import.do",
  input: mailApi["recipe.import"].input,
  depends: { putRecipe, invalidate: mailBoard.invalidate },
  run: async ({ putRecipe, invalidate }, { input, clock }) => {
    const list = importShape.safeParse(input.text);
    const items = list.success ? list.data : [];
    const good = items.flatMap((item) => {
      const recipe = recipeShape.safeParse(item);
      return recipe.success ? [recipe.data] : [];
    });

    const at = clock.currentTimeMillis();
    for (const recipe of good) putRecipe.run({ input: { recipe, at } });
    if (good.length > 0) await invalidate.run({ input: { recipes: {} } });
    return { kind: "imported" as const, saved: good.length, skipped: items.length - good.length };
  },
});
