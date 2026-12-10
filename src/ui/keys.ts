import { capsule, tag } from "@tinkered/core";

import { openPalette, toggleRail } from "./index";

const host = tag<Window>({ label: "keys.window" });

const twiceWithin = tag<number>({ label: "keys.twiceWithin", default: 500 });

const targets = tag<{
  readonly mailboxes: string;
  readonly rows: string;
  readonly current: string;
  readonly typing: string;
  readonly actions: Readonly<Record<string, readonly string[]>>;
}>({
  label: "keys.targets",
  default: {
    mailboxes: ".rail [data-mailbox]",
    rows: ".rows li:not(.leaving) > .row",
    current: "on",
    typing: "input, textarea",
    actions: {
      u: ['[aria-label="Mark unread"]'],
      r: ['[data-act="reply"]'],
      a: ['[data-act="reply-all"]:not(:disabled)'],
      F: ['[data-act="forward"]'],
      c: ['[data-act="compose"]'],
      e: ['[data-act="archive"]'],
      "#": ['[data-act="trash"]'],
      s: ['[data-act="star"]'],
      "!": ['[data-act="spam"]'],
      i: ['[data-act="images"]'],
      f: ['[data-act="wide"]'],
      "[": ['[data-act="thread-prev"]'],
      "]": ['[data-act="thread-next"]'],
      Escape: ['[data-act="wide"][aria-pressed="true"]', ".reader-head .back"],
    },
  },
});

export const keys = capsule({
  label: "keys",
  config: { window: host.required, twiceWithin, targets },
  hooks: {
    async start({ config, next, run, closing }) {
      await next();
      const { window: w, targets: at } = config;
      const doc = w.document;
      const listen = { signal: closing };
      let lastG = 0;
      let plain = false;

      w.addEventListener(
        "keydown",
        (event) => {
          const typing = doc.activeElement?.matches(at.typing) === true;
          plain = !event.ctrlKey && !event.altKey && !event.metaKey && !typing;
        },
        { signal: closing, capture: true },
      );

      w.addEventListener(
        "keydown",
        (event) => {
          const digit = /^[1-9]$/.test(event.key) ? Number(event.key) : 0;
          if (!digit || !(event.ctrlKey || event.altKey)) return;

          event.preventDefault();
          doc.querySelectorAll<HTMLElement>(at.mailboxes)[digit - 1]?.click();
        },
        listen,
      );

      w.addEventListener(
        "keydown",
        (event) => {
          const moves: Record<string, number> = { j: 1, k: -1, G: Infinity };
          const step = moves[event.key];
          if (step === undefined || !plain) return;

          const rows = [...doc.querySelectorAll<HTMLElement>(at.rows)];
          const now = rows.findIndex((row) => row.classList.contains(at.current));
          const row = rows[Math.max(0, Math.min(now + step, rows.length - 1))];
          event.preventDefault();
          row?.click();
          row?.focus({ preventScroll: true });
          w.requestAnimationFrame(() => row?.scrollIntoView({ block: "nearest" }));
        },
        listen,
      );

      w.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== "g" || !plain) return;

          const now = Date.now();
          const twice = now - lastG < config.twiceWithin;
          lastG = twice ? 0 : now;
          const first = twice ? doc.querySelector<HTMLElement>(at.rows) : null;
          first?.click();
          first?.focus({ preventScroll: true });
          w.requestAnimationFrame(() => first?.scrollIntoView({ block: "nearest" }));
        },
        listen,
      );

      w.addEventListener(
        "keydown",
        (event) => {
          const target = at.actions[event.key];
          if (!plain || target === undefined) return;

          const button = target
            .map((one) => doc.querySelector<HTMLElement>(one))
            .find((found) => found !== null);
          if (button) event.preventDefault();
          button?.click();
        },
        listen,
      );

      w.addEventListener(
        "keydown",
        (event) => {
          const slash = event.key === "/" && plain;
          const ctrlK = event.key === "k" && event.ctrlKey;
          if (!slash && !ctrlK) return;

          event.preventDefault();
          void run(
            openPalette,
            { input: { open: true } },
            { role: "handler", explain: "Opens the palette" },
          );
        },
        listen,
      );

      const heard = new WeakSet<Window>();
      w.addEventListener(
        "blur",
        () => {
          const frame = doc.activeElement;
          const inner = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
          const view = inner?.defaultView;
          if (!inner || !view || heard.has(view)) return;
          heard.add(view);

          inner.addEventListener(
            "keydown",
            (event) => {
              const copy = new KeyboardEvent("keydown", {
                key: event.key,
                code: event.code,
                ctrlKey: event.ctrlKey,
                altKey: event.altKey,
                shiftKey: event.shiftKey,
                metaKey: event.metaKey,
                repeat: event.repeat,
                bubbles: true,
                cancelable: true,
              });
              if (!w.dispatchEvent(copy)) event.preventDefault();
            },
            listen,
          );
        },
        listen,
      );

      w.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== "\\" || !event.ctrlKey) return;

          event.preventDefault();
          void run(toggleRail, {}, { role: "handler", explain: "Ctrl+\\ folds the sidebar" });
        },
        listen,
      );
    },
  },
});
