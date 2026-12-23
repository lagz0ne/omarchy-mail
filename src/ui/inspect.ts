import { capsule, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

const host = tag<Window>({ label: "inspect.window" });

const marks = tag<{ readonly id: string; readonly key: string; readonly gap: string }>({
  label: "inspect.marks",
  default: { id: "data-ui", key: "data-key", gap: " / " },
});

export const addressOf = operation({
  label: "inspect.address",
  input: z.instanceof(Element),
  depends: { marks },
  run: ({ marks: m }, { input }) => {
    const names: string[] = [];
    for (let at: Element | null = input; at; at = at.parentElement?.closest(`[${m.id}]`) ?? null) {
      const key = at.getAttribute(m.key);
      names.unshift(key ? `${at.getAttribute(m.id)}[${key}]` : `${at.getAttribute(m.id)}`);
    }
    return names.join(m.gap);
  },
});

export const inspector = capsule({
  label: "inspect",
  config: { window: host.required, marks },
  hooks: {
    async start({ config, next, closing, run }) {
      await next();
      const { window: w, marks: m } = config;
      const doc = w.document;
      const listen = { signal: closing, capture: true };

      const frame = doc.createElement("div");
      frame.className = "inspect-frame";
      frame.hidden = true;
      const label = doc.createElement("div");
      label.className = "inspect-label";
      label.hidden = true;
      doc.body.append(frame, label);
      closing.addEventListener("abort", () => {
        frame.remove();
        label.remove();
      });

      const look = { role: "worker", explain: "Names the part under the pointer" } as const;
      let on = false;
      let held: Element | null = null;
      let address = "";

      const stop = () => {
        on = false;
        held = null;
        frame.hidden = true;
        label.hidden = true;
        doc.documentElement.removeAttribute("data-inspecting");
      };

      let last: EventTarget | null = null;
      w.addEventListener(
        "pointermove",
        (event) => {
          last = event.target;
          if (!on) return;

          const found = last instanceof Element ? last.closest(`[${m.id}]`) : null;
          held = found;
          frame.hidden = !found;
          label.hidden = !found;
          if (!found) return;

          const box = found.getBoundingClientRect();
          frame.style.translate = `${box.left}px ${box.top}px`;
          frame.style.width = `${box.width}px`;
          frame.style.height = `${box.height}px`;
          void run(addressOf, { input: found }, look).then((named) => {
            address = named;
            label.textContent = named;
          });
          const x = Math.max(4, Math.min(box.left, w.innerWidth - label.offsetWidth - 4));
          const y = box.bottom + 28 < w.innerHeight ? box.bottom + 4 : Math.max(4, box.top - 26);
          label.style.translate = `${x}px ${y}px`;
        },
        listen,
      );

      w.addEventListener(
        "keydown",
        (event) => {
          if (!(event.altKey && event.shiftKey) || on) return;
          on = true;
          doc.documentElement.setAttribute("data-inspecting", "");
          last?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
        },
        listen,
      );

      w.addEventListener(
        "keyup",
        (event) => {
          if (on && !(event.altKey && event.shiftKey)) stop();
        },
        listen,
      );

      w.addEventListener("blur", stop, listen);

      w.addEventListener(
        "pointerdown",
        (event) => {
          if (!on || !held) return;
          event.preventDefault();
          event.stopPropagation();
        },
        listen,
      );

      w.addEventListener(
        "click",
        (event) => {
          if (!on || !held) return;
          event.preventDefault();
          event.stopPropagation();
          void w.navigator.clipboard.writeText(address).then(
            () => {
              label.textContent = `Copied · ${address}`;
            },
            () => {
              label.textContent = `Copy failed · ${address}`;
            },
          );
        },
        listen,
      );
    },
  },
});
