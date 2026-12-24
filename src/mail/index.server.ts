import { capsule, tag } from "@tinkered/core";

import { clients, origin, shell, signer, syncEvery } from "./config.server";
import { quickSync, syncAll } from "./sync.server";

const firstSync = tag<number>({ label: "mail.firstSync", default: 1_000 });

const quickEvery = tag<number>({ label: "mail.quickEvery", default: 15_000 });

export const mailServer = capsule({
  label: "mail.server",
  config: {
    clients: clients.required,
    origin: origin.required,
    signer: signer.required,
    syncEvery,
    firstSync,
    quickEvery,
    shell,
  },
  hooks: {
    async start({ config, next, run, closing }) {
      await next();
      if (config.syncEvery <= 0) return;

      const worker = { role: "worker", explain: "Pulls every inbox on a timer" } as const;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = async () => {
        await run(syncAll, {}, worker).catch(() => undefined);
        if (!closing.aborted) timer = setTimeout(() => void tick(), config.syncEvery);
      };
      closing.addEventListener("abort", () => clearTimeout(timer));
      timer = setTimeout(() => void tick(), config.firstSync);
      if (config.quickEvery <= 0) return;

      const quick = {
        role: "worker",
        explain: "Polls Gmail often while the queue is idle",
      } as const;
      const every = setInterval(
        () => void run(quickSync, {}, quick).catch(() => undefined),
        config.quickEvery,
      );
      closing.addEventListener("abort", () => clearInterval(every));
    },
  },
});
