import { data, operation, resource, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { sendDraft } from "@/mail/compose";
import { draft, editDraft } from "@/ui";

const inline = operation({
  label: "draft.inline",
  input: z.string(),
  run: (_, { input }) =>
    Bun.escapeHTML(input)
      .replaceAll(/\[([^\]]+)\]\((https?:\/\/[^\s)*]+)\)/g, '<a href="$2">$1</a>')
      .replaceAll(/(?<!["\w])https?:\/\/[^\s<>"'*]+/g, (url) => `<a href="${url}">${url}</a>`)
      .replaceAll(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "<strong>$1</strong>")
      .replaceAll(/(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, "<em>$1</em>")
      .replaceAll(/\+\+(?=\S)(.+?)(?<=\S)\+\+/g, "<u>$1</u>"),
});

const kinds = [
  { kind: "ul", mark: /^\s*[-•]\s+/ },
  { kind: "ol", mark: /^\s*\d+[.)]\s+/ },
  { kind: "blockquote", mark: /^>\s?/ },
  { kind: "p", mark: /^/ },
] as const;

const block = operation({
  label: "draft.block",
  input: z.object({ kind: z.string(), lines: z.array(z.string()) }),
  depends: { inline },
  run: ({ inline }, { input: { kind, lines } }) => {
    const drawn = lines.map((line) => inline.run({ input: line }));
    if (kind === "p") return `<p>${drawn.join("<br>")}</p>`;
    if (kind === "blockquote") return `<blockquote><p>${drawn.join("<br>")}</p></blockquote>`;
    return `<${kind}>${drawn.map((line) => `<li><p>${line}</p></li>`).join("")}</${kind}>`;
  },
});

const htmlOf = operation({
  label: "draft.html",
  input: z.string(),
  depends: { block },
  run: ({ block }, { input }) => {
    const blocks: { kind: string; lines: string[] }[] = [];
    for (const part of input.trim() ? input.split(/\n{2,}/) : []) {
      let last = "";
      for (const line of part.split("\n")) {
        const { kind, mark } = kinds.find((k) => k.mark.test(line)) ?? kinds[3];
        if (kind !== last) blocks.push({ kind, lines: [] });
        blocks.at(-1)?.lines.push(line.replace(mark, ""));
        last = kind;
      }
    }
    return blocks.map((b) => block.run({ input: b })).join("");
  },
});

export const richText = resource({
  label: "draft.richText",
  config: {},
  depends: () => ({ draft }),
  factory: ({ draft: { text } }) =>
    /\*\S|\+\+\S|\]\(http|^\s*[-•]\s|^\s*\d+[.)]\s|^>/m.test(text)
      ? text.replaceAll(/\+\+(?=\S)(.+?)(?<=\S)\+\+/g, "$1")
      : "",
});

const caret = data({ label: "draft.caret", initial: 0 });

export const writeDraft = operation({
  label: "draft.write",
  input: z.object({ text: z.string() }),
  depends: {
    draft: draft.atScope.controller,
    caret: caret.atScope.controller,
    htmlOf,
    editDraft,
  },
  run: ({ draft, caret, htmlOf, editDraft }, { input: { text } }) => {
    const was = draft.get().text;
    const most = Math.min(was.length, text.length);
    let same = 0;
    while (same < most && was.at(-1 - same) === text.at(-1 - same)) same += 1;

    caret.set(text.length - same);
    return editDraft.run({ input: { text, html: htmlOf.run({ input: text }) } });
  },
});

const wraps = { bold: "**", italic: "*", underline: "++" } as const;

const wordAt = operation({
  label: "draft.wordAt",
  input: z.object({ text: z.string(), at: z.number() }),
  run: (_, { input: { text, at } }) => {
    const from = at - (/\S*$/.exec(text.slice(0, at))?.[0].length ?? 0);
    const to = at + (/^\S*/.exec(text.slice(at))?.[0].length ?? 0);
    const line = text.slice(text.lastIndexOf("\n", from - 1) + 1, to);
    return { from, to, line, word: text.slice(from, to) };
  },
});

const wrap = operation({
  label: "draft.wrap",
  input: z.object({ text: z.string(), at: z.number(), mark: z.string() }),
  depends: { wordAt },
  run: ({ wordAt }, { input: { text, at, mark } }) => {
    const { from, to, line, word } = wordAt.run({ input: { text, at } });
    const plain = mark === "*" ? line.replaceAll("**", "") : line;
    const open = plain.split(mark).length % 2 === 0;
    const inside = word.slice(mark.length, -mark.length);
    const before = text.slice(0, from);
    const after = text.slice(to);

    if (inside && word === mark + inside + mark) return before + inside + after;
    if (open || word === "") return before + word + mark + after;
    return before + mark + word + mark + after;
  },
});

const heads = { bullets: "- ", numbers: "1. ", quote: "> " } as const;

const prefix = operation({
  label: "draft.prefix",
  input: z.object({ text: z.string(), at: z.number(), head: z.string() }),
  run: (_, { input: { text, at, head } }) => {
    const from = text.lastIndexOf("\n", at - 1) + 1;
    const line = text.slice(from);
    const old = /^(?:[-•]\s+|\d+[.)]\s+|>\s?)/.exec(line)?.[0] ?? "";
    const same = old !== "" && old.trimEnd().at(-1) === head.trimEnd().at(-1);
    return text.slice(0, from) + (same ? "" : head) + line.slice(old.length);
  },
});

export const styles = ["bold", "italic", "underline", "bullets", "numbers", "quote"] as const;

export const styleDraft = operation({
  label: "draft.style",
  input: z.object({ style: z.enum(styles) }),
  depends: {
    draft: draft.atScope.controller,
    caret: caret.atScope.controller,
    wrap,
    prefix,
    writeDraft,
  },
  run: ({ draft, caret, wrap, prefix, writeDraft }, { input: { style } }) => {
    const { text, phase } = draft.get();
    if (phase === "sending" || phase === "closed") return "" as const;

    const at = Math.min(caret.get(), text.length);
    const next =
      style === "bold" || style === "italic" || style === "underline"
        ? wrap.run({ input: { text, at, mark: wraps[style] } })
        : prefix.run({ input: { text, at, head: heads[style] } });
    writeDraft.run({ input: { text: next } });
    return next;
  },
});

export const postDraft = operation({
  label: "draft.post",
  depends: { draft: draft.atScope.controller, sendDraft },
  run: async ({ draft, sendDraft }) => {
    const { phase, to } = draft.get();
    if (phase === "sending" || !/[^\s,;]/.test(to)) return "unready" as const;
    return sendDraft.run();
  },
});

const chords = tag<Readonly<Record<string, (typeof styles)[number]>>>({
  label: "draft.chords",
  default: {
    "ctrl+b": "bold",
    "ctrl+i": "italic",
    "ctrl+u": "underline",
    "ctrl+shift+8": "bullets",
    "ctrl+shift+*": "bullets",
    "ctrl+shift+7": "numbers",
    "ctrl+shift+&": "numbers",
    "ctrl+shift+b": "quote",
  },
});

export const pressDraft = operation({
  label: "draft.press",
  input: z.object({ key: z.string(), ctrl: z.boolean(), shift: z.boolean() }),
  depends: { chords, styleDraft, postDraft },
  run: async ({ chords, styleDraft, postDraft }, { input }) => {
    const { key, ctrl, shift } = input;
    const style = chords[`${ctrl ? "ctrl+" : ""}${shift ? "shift+" : ""}${key.toLowerCase()}`];
    if (style) styleDraft.run({ input: { style } });
    else if (ctrl && key === "enter") await postDraft.run();
    else return "none" as const;
    return "done" as const;
  },
});
