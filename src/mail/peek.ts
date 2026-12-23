import { capsule, data, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi } from "./contract";

const brief = z.object({
  subject: z.string(),
  from: z.object({ name: z.string(), address: z.string() }),
  text: z.string(),
  files: z.number(),
  srcdoc: z.string(),
});

export type Brief = z.infer<typeof brief>;

type Seen = {
  readonly gone: number;
  readonly want: string;
  readonly id: string;
  readonly top: number;
  readonly left: number;
  readonly brief: Brief | null;
};

const nothing: Seen = { gone: 0, want: "", id: "", top: 0, left: 0, brief: null };

export const peek = data<Seen>({ label: "mail.peek", initial: nothing });

export const showPeek = operation({
  label: "mail.peek.show",
  input: z.object({ id: z.string(), top: z.number(), left: z.number() }),
  depends: { seen: peek.atScope.controller, ask: mailApi["mail.brief"] },
  run: async ({ seen, ask }, { input }) => {
    const out = await ask.run({ input: { id: input.id } }).catch(() => null);
    if (seen.get().want !== input.id) return "moved" as const;
    if (out?.kind !== "brief") return "none" as const;

    seen.set({ ...seen.get(), ...input, brief: brief.parse(out) });
    return "shown" as const;
  },
});

const timing = tag<{ readonly intent: number; readonly linger: number; readonly warm: number }>({
  label: "peek.timing",
  default: { intent: 420, linger: 140, warm: 1_200 },
});

export const aimPeek = operation({
  label: "mail.peek.aim",
  input: z.object({ id: z.string(), on: z.boolean() }),
  depends: { seen: peek.atScope.controller, timing },
  run: ({ seen, timing }, { input, clock }) => {
    const was = seen.get();
    if (!input.id || input.id === was.want || input.on) return -1;

    const warm = was.id !== "" || clock.currentTimeMillis() - was.gone < timing.warm;
    seen.set({ ...was, want: input.id });
    return warm ? 60 : timing.intent;
  },
});

export const hidePeek = operation({
  label: "mail.peek.hide",
  depends: { seen: peek.atScope.controller },
  run: ({ seen }, { clock }) => {
    const was = seen.get();
    if (!was.want && !was.id) return "hidden" as const;

    seen.set({ ...nothing, gone: was.id ? clock.currentTimeMillis() : was.gone });
    return "hid" as const;
  },
});

const host = tag<Window>({ label: "peek.window" });

const targets = tag<{ readonly row: string; readonly list: string }>({
  label: "peek.targets",
  default: { row: ".rows .row[data-id]", list: ".rows" },
});

export const peeker = capsule({
  label: "peek",
  config: { window: host.required, timing, targets },
  hooks: {
    async start({ config, next, run, closing }) {
      await next();
      const w = config.window;
      const at = config.targets;
      const meta = { role: "handler", explain: "Shows the brief of a hovered mail" } as const;
      let timer = 0;
      let shut = 0;

      w.document.addEventListener(
        "pointerover",
        (event) => {
          const target = event.target instanceof Element ? event.target : null;
          const row = target?.closest<HTMLElement>(at.row);
          if (!row) return;

          w.clearTimeout(shut);
          const id = row.dataset.id ?? "";
          const right = row.closest(at.list)?.getBoundingClientRect().right ?? 0;
          const place = { id, top: row.getBoundingClientRect().top, left: right + 10 };

          void run(aimPeek, { input: { id, on: row.classList.contains("on") } }, meta).then(
            (wait) => {
              if (wait < 0) return;
              w.clearTimeout(timer);
              timer = w.setTimeout(() => void run(showPeek, { input: place }, meta), wait);
            },
          );
        },
        { signal: closing },
      );

      w.document.addEventListener(
        "pointerout",
        (event) => {
          const to = event.relatedTarget instanceof Element ? event.relatedTarget : null;
          if (to?.closest(at.row)) return;

          w.clearTimeout(timer);
          shut = w.setTimeout(() => void run(hidePeek, {}, meta), config.timing.linger);
        },
        { signal: closing },
      );

      for (const kind of ["pointerdown", "keydown", "wheel"] as const) {
        w.addEventListener(
          kind,
          () => {
            w.clearTimeout(timer);
            void run(hidePeek, {}, meta);
          },
          { signal: closing, capture: true, passive: true },
        );
      }
      closing.addEventListener("abort", () => {
        w.clearTimeout(timer);
        w.clearTimeout(shut);
      });
    },
  },
});
