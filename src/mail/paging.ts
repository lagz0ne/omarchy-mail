import { capsule, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi } from "./contract";

const host = tag<Window>({ label: "paging.window" });

const reach = tag<number>({ label: "paging.reach", default: 600 });

const list = tag<string>({ label: "paging.list", default: "ol.rows[data-box]" });

export const askMore = operation({
  label: "mail.askMore",
  input: z.object({ box: z.string() }),
  depends: { more: mailApi["mail.more"] },
  run: async ({ more }, { input }) => {
    const out = await more.run({ input });
    return out.kind;
  },
});

export const paging = capsule({
  label: "paging",
  config: { window: host.required, reach, list },
  hooks: {
    async start({ config, next, run, closing }) {
      await next();
      const w = config.window;
      const meta = { role: "handler", explain: "Shows older mail at the end of a list" } as const;
      const asked = new Map<string, number>();

      w.document.addEventListener(
        "scroll",
        (event) => {
          const rows = event.target instanceof Element ? event.target : null;
          const box = rows?.matches(config.list) ? rows.getAttribute("data-box") : null;
          if (!rows || box === null) return;
          if (rows.scrollHeight - rows.scrollTop - rows.clientHeight > config.reach) return;

          const count = rows.childElementCount;
          if (asked.get(box) === count) return;
          asked.set(box, count);
          void run(askMore, { input: { box } }, meta).catch(() => asked.delete(box));
        },
        { capture: true, passive: true, signal: closing },
      );
    },
  },
});
