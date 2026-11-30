import { capsule, tag } from "@tinkered/core";

import { moveAccount, saveOrder } from "./index";

const host = tag<Window>({ label: "reorder.window" });

const targets = tag<{
  readonly grip: string;
  readonly item: string;
  readonly surface: string;
}>({
  label: "reorder.targets",
  default: { grip: "[data-order-grip]", item: "[data-order]", surface: ".rail" },
});

const slack = tag<number>({ label: "reorder.slack", default: 5 });

export const reorder = capsule({
  label: "reorder",
  config: { window: host.required, targets, slack },
  hooks: {
    async start({ config, next, run, closing }) {
      await next();
      const w = config.window;
      const doc = w.document;
      const at = config.targets;
      const listen = { signal: closing };
      let held: { id: string; y: number; moved: boolean } | null = null;

      w.addEventListener(
        "pointerdown",
        (event) => {
          if (event.button !== 0 || !(event.target instanceof Element)) return;
          const id = event.target.closest(at.grip)?.getAttribute("data-order-grip");
          if (id) held = { id, y: event.clientY, moved: false };
        },
        listen,
      );

      w.addEventListener(
        "pointermove",
        (event) => {
          if (!held || held.moved || Math.abs(event.clientY - held.y) < config.slack) return;

          held.moved = true;
          doc.querySelector(at.surface)?.setAttribute("data-reordering", "");
          [...doc.querySelectorAll(at.item)]
            .find((el) => el.getAttribute("data-order") === held?.id)
            ?.setAttribute("data-held", "");
        },
        listen,
      );

      w.addEventListener(
        "pointermove",
        (event) => {
          if (!held?.moved) return;

          const list = [...doc.querySelectorAll<HTMLElement>(at.item)].map((el) => ({
            id: el.getAttribute("data-order") ?? "",
            box: el.getBoundingClientRect(),
          }));
          const from = list.findIndex((one) => one.id === held?.id);
          const to = list.findIndex((one, i) => {
            const mid = one.box.top + one.box.height / 2;
            return i < from
              ? event.clientY < mid && event.clientY >= one.box.top
              : i > from && event.clientY > mid && event.clientY <= one.box.bottom;
          });
          if (from < 0 || to < 0) return;

          const id = held.id;
          const order = list.map((one) => one.id).filter((one) => one !== id);
          order.splice(to, 0, id);
          void run(
            moveAccount,
            { input: { order } },
            { role: "handler", explain: "Moves the dragged account" },
          );
        },
        listen,
      );

      w.addEventListener(
        "pointerup",
        () => {
          const was = held;
          held = null;
          if (!was?.moved) return;

          doc.querySelector(at.surface)?.removeAttribute("data-reordering");
          doc.querySelector("[data-held]")?.removeAttribute("data-held");
          const after = new AbortController();
          w.addEventListener(
            "click",
            (event) => {
              event.preventDefault();
              event.stopPropagation();
            },
            { capture: true, once: true, signal: AbortSignal.any([closing, after.signal]) },
          );
          w.setTimeout(() => after.abort(), 0);
          void run(saveOrder, {}, { role: "handler", explain: "Keeps the account order" });
        },
        listen,
      );
    },
  },
});
