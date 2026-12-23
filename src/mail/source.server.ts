import { operation } from "@tinkered/core";
import { z } from "zod/mini";

import { textOf } from "./render.server";
import { arrive } from "./route.server";
import { indexBody, keepChunks, keepRaw } from "./store.server";

export const keepSource = operation({
  label: "mail.keepSource",
  input: z.object({ account: z.string(), pid: z.string(), mime: z.instanceof(Uint8Array) }),
  depends: { keepRaw, textOf, indexBody, keepChunks, arrive },
  run: async ({ keepRaw, textOf, indexBody, keepChunks, arrive }, { input }) => {
    keepRaw.run({ input });
    const text = await textOf.run({ input: { mime: input.mime } });
    indexBody.run({ input: { account: input.account, pid: input.pid, text } });
    keepChunks.run({ input: { account: input.account, pid: input.pid, text } });
    await arrive.settle({ input });
  },
});
