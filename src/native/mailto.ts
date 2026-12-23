import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { tell } from "@/mail/hope";
import { closeDraft, draft, startDraft } from "@/ui";

import { writeDraft } from "./draft";
import { accounts } from "./rows";

const longest = tag<{ readonly head: number; readonly body: number }>({
  label: "mailto.longest",
  default: { head: 2_000, body: 50_000 },
});

const patience = tag<{ readonly tries: number; readonly every: number }>({
  label: "mailto.patience",
  default: { tries: 100, every: 100 },
});

const plain = operation({
  label: "mailto.plain",
  input: z.string(),
  run: (_, { input }) => {
    try {
      return decodeURIComponent(input);
    } catch {
      return input;
    }
  },
});

const partsOf = operation({
  label: "mailto.parts",
  input: z.object({ url: z.string() }),
  depends: { plain },
  run: ({ plain }, { input: { url } }) => {
    const [, address = "", query = ""] = /^mailto:([^?#]*)\??([^#]*)/i.exec(url) ?? [];
    const pairs = query.replaceAll("&amp;", "&").split("&");
    const named = pairs.map((pair) => {
      const at = `${pair}=`.indexOf("=");
      return {
        name: pair.slice(0, at).toLowerCase(),
        value: plain.run({ input: pair.slice(at + 1) }),
      };
    });
    return [{ name: "to", value: plain.run({ input: address }) }, ...named].filter((p) => p.value);
  },
});

const gather = operation({
  label: "mailto.gather",
  input: z.object({
    parts: z.array(z.object({ name: z.string(), value: z.string() })),
    name: z.string(),
    between: z.string(),
  }),
  run: (_, { input: { parts, name, between } }) =>
    parts
      .filter((p) => p.name === name)
      .map((p) => p.value)
      .join(between),
});

const header = operation({
  label: "mailto.header",
  input: gather.input,
  depends: { gather, longest },
  run: ({ gather, longest }, { input }) =>
    gather
      .run({ input })
      .replaceAll(/\p{Cc}+/gu, " ")
      .slice(0, longest.head),
});

export const readMailto = operation({
  label: "mailto.read",
  input: z.object({ url: z.string() }),
  depends: { partsOf, gather, header, longest },
  run: ({ partsOf, gather, header, longest }, { input }) => {
    const parts = partsOf.run({ input });
    const body = gather.run({ input: { parts, name: "body", between: "\n" } });
    return {
      to: header.run({ input: { parts, name: "to", between: ", " } }),
      cc: header.run({ input: { parts, name: "cc", between: ", " } }),
      subject: header.run({ input: { parts, name: "subject", between: " " } }),
      text: body.replaceAll(/\r\n?/g, "\n").slice(0, longest.body),
    };
  },
});

const firstAccount = operation({
  label: "mailto.account",
  depends: { accounts: accounts({}), patience },
  run: async ({ accounts, patience }, { clock }) => {
    for (let n = 0; n < patience.tries && accounts.get().length === 0; n++) {
      await clock.sleep(patience.every);
    }
    return accounts.get()[0]?.id ?? "";
  },
});

export const composeTo = operation({
  label: "native.composeTo",
  input: z.object({ url: z.string() }),
  depends: {
    draft: draft.atScope.controller,
    readMailto,
    firstAccount,
    closeDraft,
    startDraft,
    writeDraft,
    tell,
  },
  run: async (deps, { input }) => {
    const { text, ...head } = deps.readMailto.run({ input });
    const account = await deps.firstAccount.run();
    if (!account) return "nobody" as const;

    const now = deps.draft.get();
    const kept = now.phase !== "closed" && (now.text.trim() !== "" || now.phase === "sending");
    if (kept) {
      deps.tell.run({ input: { text: "Finish or discard your draft, then click the link again" } });
      return "busy" as const;
    }

    deps.closeDraft.run();
    deps.startDraft.run({ input: { mode: "new", account, reply: "", ...head } });
    if (text) deps.writeDraft.run({ input: { text } });
    return "started" as const;
  },
});
