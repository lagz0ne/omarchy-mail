import { operation } from "@tinkered/core";
import { z } from "zod/mini";

import { beginSend, endSend } from "@/ui";

import { mailApi, sendAnswer, type SendAnswer } from "./contract";

export const sendWords = operation({
  label: "compose.words",
  input: sendAnswer,
  run: (_, { input }) => {
    switch (input.kind) {
      case "sent":
        return "";
      case "failed":
        return input.error;
      case "gone":
        return "That mail or account is gone";
      case "duplicate":
        return "This mail is already on its way";
    }
  },
});

export const addressesIn = operation({
  label: "compose.addresses",
  input: z.string(),
  run: (_, { input }) => input.split(/[\s,;]+/).filter(Boolean),
});

export const sendDraft = operation({
  label: "compose.send",
  depends: { beginSend, endSend, send: mailApi["mail.send"], sendWords, addressesIn },
  run: async ({ beginSend, endSend, send, sendWords, addressesIn }) => {
    const draft = beginSend.run();
    if (!draft) return "refused" as const;

    const to = addressesIn.run({ input: draft.to });
    const cc = addressesIn.run({ input: draft.cc });
    const { account, subject, text, html, mode, quote, reply, key } = draft;
    const input = { account, to, cc, subject, text, html };
    const answer = await send
      .run({ input: { ...input, mode, quote, reply, key } })
      .catch((): SendAnswer => ({ kind: "failed", error: "Could not reach Mail to send" }));
    endSend.run({ input: { key, error: sendWords.run({ input: answer }) } });
    return answer.kind;
  },
});
