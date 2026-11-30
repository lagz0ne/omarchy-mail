import { capsule, tag } from "@tinkered/core";

const host = tag<Window>({ label: "strips.window" });

const strip = tag<string>({ label: "strips.selector", default: ".strip" });

export const strips = capsule({
  label: "strips",
  config: { window: host.required, strip },
  hooks: {
    async start({ config, next, closing }) {
      await next();
      config.window.addEventListener(
        "wheel",
        (event) => {
          const target = event.target instanceof Element ? event.target : null;
          const row = target?.closest<HTMLElement>(config.strip);
          if (!row || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;

          const room = row.scrollWidth - row.clientWidth;
          const next = Math.max(0, Math.min(room, row.scrollLeft + event.deltaY));
          if (next === row.scrollLeft) return;

          event.preventDefault();
          row.scrollLeft = next;
        },
        { signal: closing, passive: false },
      );
    },
  },
});
