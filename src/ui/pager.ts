import { capsule, tag } from "@tinkered/core";

const host = tag<Window>({ label: "pager.window" });

const marks = tag<{
  readonly pages: string;
  readonly sheet: string;
  readonly go: string;
}>({
  label: "pager.marks",
  default: {
    pages: ".pages",
    sheet: ".sheet",
    go: ".sheet-go",
  },
});

export const pager = capsule({
  label: "pager",
  config: { window: host.required, marks },
  hooks: {
    async start({ config, next, closing }) {
      await next();
      const { window: w, marks: m } = config;
      const doc = w.document;
      let last: Element | null = null;

      const watch = new MutationObserver(() => {
        const open = doc.querySelector(`${m.pages} ${m.sheet}.on`);
        if (open === last) return;

        const turned = last?.isConnected === true && last.parentElement === open?.parentElement;
        last = open;
        doc.querySelectorAll("[data-aim]").forEach((was) => was.removeAttribute("data-aim"));
        open?.setAttribute("data-aim", "");
        open?.scrollIntoView({
          inline: "center",
          block: "nearest",
          behavior: turned ? "smooth" : "instant",
        });
      });
      watch.observe(doc.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
      closing.addEventListener("abort", () => watch.disconnect());

      w.addEventListener(
        "scrollend",
        (event) => {
          const pages = event.target instanceof Element ? event.target : null;
          if (!pages?.matches(m.pages)) return;

          const room = pages.getBoundingClientRect();
          const middle = room.left + room.width / 2;
          const nearest = [...pages.querySelectorAll(m.sheet)]
            .map((sheet) => {
              const box = sheet.getBoundingClientRect();
              return { sheet, off: Math.abs(box.left + box.width / 2 - middle) };
            })
            .sort((a, b) => a.off - b.off)[0];
          nearest?.sheet.querySelector<HTMLElement>(m.go)?.click();
        },
        { signal: closing, capture: true },
      );

      let quietUntil = 0;
      w.addEventListener(
        "wheel",
        (event) => {
          const target = event.target;
          if (!(target instanceof Element) || target.closest(`${m.sheet}.on`)) return;
          const pages = target.closest(m.pages);
          if (!pages || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;

          event.preventDefault();
          if (event.timeStamp < quietUntil) return;
          quietUntil = event.timeStamp + 450;
          const to = pages.querySelector(
            event.deltaY > 0 ? `[data-aim] + ${m.sheet}` : `${m.sheet}:has(+ [data-aim])`,
          );
          if (!to) return;

          pages.querySelectorAll("[data-aim]").forEach((was) => was.removeAttribute("data-aim"));
          to.setAttribute("data-aim", "");
          to.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
        },
        { signal: closing, passive: false },
      );
    },
  },
});
