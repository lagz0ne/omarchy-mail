import { capsule, tag } from "@tinkered/core";

import { layout, railOpen, saveLayout, toggleRail } from "./index";

const host = tag<Window>({ label: "drag.window" });

export const limits = tag<{
  readonly rail: readonly [number, number];
  readonly list: readonly [number, number];
}>({
  label: "drag.limits",
  default: { rail: [140, 360], list: [260, 640] },
});

export const fold = tag<{ readonly below: number; readonly shut: number }>({
  label: "drag.fold",
  default: { below: 96, shut: 52 },
});

const grip = tag<string>({ label: "drag.grip", default: "[data-pane]" });

const surface = tag<string>({ label: "drag.surface", default: ".app" });

export const drag = capsule({
  label: "drag",
  config: { window: host.required, limits, fold, grip, surface },
  hooks: {
    async start({ config, next, load, run, closing }) {
      await next();
      const w = config.window;
      const sizes = load(layout, { role: "state", explain: "The pane widths, while dragged" });
      const open = load(railOpen, { role: "state", explain: "Whether a drag folds the sidebar" });
      const listen = { signal: closing };
      let held: { pane: "rail" | "list"; x: number; w: number } | null = null;
      let turning = false;

      w.addEventListener(
        "pointerdown",
        (event) => {
          const target = w.document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest(config.grip);
          const pane = target?.getAttribute("data-pane");
          if (pane !== "rail" && pane !== "list") return;

          event.preventDefault();
          const shut = pane === "rail" && !open.get();
          held = { pane, x: event.clientX, w: shut ? config.fold.shut : sizes.get()[pane] };
          w.document.querySelector(config.surface)?.setAttribute("data-dragging", "");
        },
        listen,
      );

      w.addEventListener(
        "pointermove",
        (event) => {
          if (!held) return;

          const width = held.w + event.clientX - held.x;
          if (held.pane === "rail") {
            const folds = width < config.fold.below;
            if (folds === open.get() && !turning) {
              turning = true;
              void run(
                toggleRail,
                {},
                { role: "handler", explain: "A drag past the narrowest width folds the sidebar" },
              ).finally(() => {
                turning = false;
              });
            }
            if (folds) return;
          }

          const [min, max] = config.limits[held.pane];
          sizes.set({ ...sizes.get(), [held.pane]: Math.min(max, Math.max(min, width)) });
        },
        listen,
      );

      w.addEventListener(
        "pointerup",
        () => {
          if (!held) return;

          held = null;
          w.document.querySelector(config.surface)?.removeAttribute("data-dragging");
          void run(
            saveLayout,
            { input: sizes.get() },
            { role: "handler", explain: "Keeps the widths" },
          );
        },
        listen,
      );
    },
  },
});
