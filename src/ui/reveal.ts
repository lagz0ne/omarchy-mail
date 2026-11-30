import { capsule, tag } from "@tinkered/core";

const host = tag<Window>({ label: "reveal.window" });

const marks = tag<{ readonly row: string; readonly on: string; readonly list: string }>({
  label: "reveal.marks",
  default: { row: ".rows .row", on: "on", list: ".rows" },
});

export const reveal = capsule({
  label: "reveal",
  config: { window: host.required, marks },
  hooks: {
    async start({ config, next, closing }) {
      await next();
      const { window: w, marks: m } = config;
      const doc = w.document;

      let last: Element | null = null;
      const watch = new MutationObserver(() => {
        const row = doc.querySelector(`${m.row}.${m.on}`);
        if (row === last) return;
        last = row;
        const list = row?.closest(m.list);
        if (!row || !list) return;

        const box = row.getBoundingClientRect();
        const room = list.getBoundingClientRect();
        if (box.top >= room.top && box.bottom <= room.bottom) return;
        row.scrollIntoView({ block: "center" });
      });
      watch.observe(doc.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
      closing.addEventListener("abort", () => watch.disconnect());
    },
  },
});
