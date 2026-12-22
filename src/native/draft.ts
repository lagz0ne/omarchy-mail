import { operation } from "@tinkered/core";
import { z } from "zod";

import { sendDraft } from "@/mail/compose";
import { draft, editDraft } from "@/ui";

const linked = operation({
  label: "draft.linked",
  input: z.string(),
  run: (_, { input }) =>
    Bun.escapeHTML(input).replaceAll(
      /https?:\/\/[^\s<>"']+/g,
      (url) => `<a href="${url}">${url}</a>`,
    ),
});

export const writeDraft = operation({
  label: "draft.write",
  input: z.object({ text: z.string() }),
  depends: { linked, editDraft },
  run: ({ linked, editDraft }, { input }) => {
    const { text } = input;
    const parts = text.trim() ? text.split(/\n{2,}/) : [];
    const html = parts
      .map((part) => part.split("\n").map((line) => linked.run({ input: line })))
      .map((lines) => `<p>${lines.join("<br>")}</p>`)
      .join("");
    return editDraft.run({ input: { text, html } });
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
