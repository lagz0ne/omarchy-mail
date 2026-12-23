import { capsule, data, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi } from "./contract";
import { picking, pickInMail } from "./teach";

const host = tag<Window>({ label: "links.window" });

const frames = tag<string>({ label: "links.frames", default: "iframe[data-mail]" });

const shut = { url: "", id: "", x: 0, y: 0 };

export const linkMenu = data({ label: "mail.linkMenu", initial: shut });

export const linkRemember = data({
  label: "mail.linkRemember",
  initial: z.enum(["none", "host", "sender"]).parse("host"),
});

export const rememberLink = operation({
  label: "mail.linkRemember.set",
  input: z.enum(["none", "host", "sender"]),
  depends: { remember: linkRemember.atScope.controller },
  run: ({ remember }, { input }) => {
    remember.set(input);
    return input;
  },
});

export const followLink = operation({
  label: "mail.followLink",
  input: z.object({ url: z.string(), id: z.string() }),
  depends: { open: mailApi["link.open"] },
  run: async ({ open }, { input }) => {
    const out = await open.run({ input: { ...input, remember: "none" } });
    return out.kind;
  },
});

export const showLinkMenu = operation({
  label: "mail.linkMenu.show",
  input: z.object({ url: z.string(), id: z.string(), x: z.number(), y: z.number() }),
  depends: { menu: linkMenu.atScope.controller },
  run: ({ menu }, { input }) => {
    menu.set(input);
    return input.url;
  },
});

export const hideLinkMenu = operation({
  label: "mail.linkMenu.hide",
  depends: { menu: linkMenu.atScope.controller },
  run: ({ menu }) => {
    const was = menu.get().url;
    menu.set(shut);
    return was !== "";
  },
});

export const chooseLink = operation({
  label: "mail.linkMenu.choose",
  input: z.object({ target: z.string(), remember: z.enum(["none", "host", "sender"]) }),
  depends: { menu: linkMenu.atScope.controller, open: mailApi["link.open"] },
  run: async ({ menu, open }, { input }) => {
    const { url, id } = menu.get();
    if (!url) return "shut" as const;

    menu.set(shut);
    const out = await open.run({ input: { url, id, ...input } });
    return out.kind;
  },
});

const gestureShape = z.object({
  type: z.enum(["click", "auxclick", "contextmenu"]),
  button: z.number(),
  shift: z.boolean(),
  url: z.string(),
  text: z.string(),
  id: z.string(),
  x: z.number(),
  y: z.number(),
});

const linkAction = operation({
  label: "mail.linkAction",
  input: gestureShape,
  depends: { showLinkMenu, followLink },
  run: async ({ showLinkMenu, followLink }, { input }) => {
    const { url, id, x, y } = input;
    const menu = input.type === "contextmenu" || (input.type === "click" && input.shift);
    if (menu) return showLinkMenu.run({ input: { url, id, x, y } });

    const follow = input.type === "click" || input.button === 1;
    return follow ? followLink.run({ input: { url, id } }) : "none";
  },
});

export const linkGesture = operation({
  label: "mail.linkGesture",
  input: gestureShape,
  depends: { linkAction, picking: picking.atScope.controller, pickInMail },
  run: async ({ linkAction, picking, pickInMail }, { input }) => {
    const { url, id, text } = input;
    const pick = input.type === "click" && id !== "" && picking.get() === id;
    if (pick) return pickInMail.run({ input: { id, pick: { kind: "link", url, text } } });

    return linkAction.run({ input });
  },
});

export const pickSelection = operation({
  label: "mail.recipe.pickSelection",
  input: z.object({ id: z.string(), value: z.string(), before: z.string() }),
  depends: { picking: picking.atScope.controller, pickInMail },
  run: async ({ picking, pickInMail }, { input }) => {
    const value = input.value.trim();
    if (!input.id || picking.get() !== input.id) return "none";
    if (value === "" || value.length > 64) return "none";

    const pick = { kind: "code" as const, value, before: input.before.slice(-160) };
    return pickInMail.run({ input: { id: input.id, pick } });
  },
});

export const links = capsule({
  label: "links",
  config: { window: host.required, frames },
  hooks: {
    async start({ config, next, run, closing }) {
      await next();
      const w = config.window;
      const listen = { signal: closing };
      const meta = { role: "handler", explain: "Opens a link of a mail in its browser" } as const;
      const wired = new WeakSet<Document>();

      w.document.addEventListener(
        "load",
        (event) => {
          const frame = event.target;
          if (!(frame instanceof HTMLIFrameElement) || !frame.matches(config.frames)) return;
          const doc = frame.contentDocument;
          if (!doc || wired.has(doc)) return;
          wired.add(doc);

          for (const type of ["click", "auxclick", "contextmenu"] as const) {
            doc.addEventListener(
              type,
              (event) => {
                const path = event.composedPath();
                const link = [...doc.links].find((l) => path.includes(l));
                if (!link) return;

                if (!/^https?:/i.test(link.href)) return;

                event.preventDefault();
                const box = frame.getBoundingClientRect();
                const input = {
                  type,
                  button: event.button,
                  shift: event.shiftKey,
                  url: link.href,
                  text: link.textContent ?? "",
                  id: frame.dataset.mail ?? "",
                  x: box.left + event.clientX,
                  y: box.top + event.clientY,
                };
                void run(linkGesture, { input }, meta);
              },
              listen,
            );
          }

          doc.addEventListener(
            "mouseup",
            () => {
              const selection = doc.getSelection();
              const range = selection?.rangeCount ? selection.getRangeAt(0) : null;

              const head = doc.createRange();
              head.setStart(doc.body, 0);
              if (range) head.setEnd(range.startContainer, range.startOffset);

              const input = {
                id: frame.dataset.mail ?? "",
                value: range ? range.toString() : "",
                before: range ? head.toString() : "",
              };
              void run(pickSelection, { input }, meta);
            },
            listen,
          );
        },
        { capture: true, signal: closing },
      );
    },
  },
});
