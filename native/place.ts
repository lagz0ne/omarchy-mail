import { capsule, data, operation, tag } from "@tinkered/core";
import { z } from "zod";

import { mailApi, mailBoard, type Opened } from "@/mail/contract";
import { hopeAct, hopeMark, forget, hopes } from "@/mail/hope";
import { armed, draft, startDraft } from "@/ui";

export const screens = ["mail", "calendar", "settings"] as const;

type Place = {
  readonly screen: (typeof screens)[number];
  readonly box: string;
  readonly id: string;
  readonly images: boolean;
  readonly tab: string;
  readonly part: string;
};

const home: Place = {
  screen: "mail",
  box: "all",
  id: "",
  images: false,
  tab: "accounts",
  part: "theme",
};

export const place = data<Place>({ label: "native.place", initial: home });

type Shown = {
  readonly id: string;
  readonly state: "none" | "loading" | "ready" | "gone" | "failed";
  readonly message: Opened | null;
};

const nothing: Shown = { id: "", state: "none", message: null };

export const shown = data<Shown>({ label: "native.shown", initial: nothing });

export const order = data<readonly string[]>({ label: "native.order", initial: [] });

export const showBox = operation({
  label: "native.showBox",
  input: z.object({ box: z.string() }),
  depends: {
    place: place.atScope.controller,
    shown: shown.atScope.controller,
    armed: armed.atScope.controller,
    pull: mailApi["mail.pull"],
  },
  run: async ({ place, shown, armed, pull }, { input }) => {
    const moved = place.get().box !== input.box || place.get().screen !== "mail";
    place.set({ ...place.get(), screen: "mail", box: input.box, id: "", images: false });
    shown.set(nothing);
    armed.set("");
    if (!moved) return "same" as const;

    await pull.run({ input }).catch(() => null);
    return "moved" as const;
  },
});

export const showScreen = operation({
  label: "native.showScreen",
  input: z.object({
    screen: z.enum(["calendar", "settings"]),
    tab: z.string().optional(),
    part: z.string().optional(),
  }),
  depends: { place: place.atScope.controller, shown: shown.atScope.controller },
  run: ({ place, shown }, { input }) => {
    const { screen, tab = "accounts", part = "theme" } = input;
    place.set({ ...place.get(), screen, tab, part, id: "", images: false });
    shown.set(nothing);
    return input.screen;
  },
});

const foundOf = (out: Opened | { readonly kind: "gone" } | null) => {
  if (!out) return { state: "failed", message: null } as const;
  if (out.kind === "gone") return { state: "gone", message: null } as const;
  return { state: "ready", message: out } as const;
};

export const openMail = operation({
  label: "native.openMail",
  input: z.object({ id: z.string(), images: z.boolean().optional() }),
  depends: {
    place: place.atScope.controller,
    shown: shown.atScope.controller,
    open: mailApi["mail.open"],
    invalidate: mailBoard.invalidate,
  },
  run: async ({ place, shown, open, invalidate }, { input }) => {
    const { id, images = false } = input;
    place.set({ ...place.get(), screen: "mail", id, images });
    const keep = shown.get().message;
    const same = keep?.id === input.id;
    shown.set({ id: input.id, state: "loading", message: same ? keep : null });

    const out = await open.run({ input: { id, images } }).catch(() => null);
    const now = place.get();
    if (now.id !== id || now.images !== images) return "moved" as const;

    shown.set({ id, ...foundOf(out) });
    await invalidate.run({ input: { messages: {}, folders: {} } });
    return out?.kind ?? ("failed" as const);
  },
});

export const goTo = operation({
  label: "native.goTo",
  input: z.object({ path: z.string() }),
  depends: { showBox, showScreen, openMail },
  run: async ({ showBox, showScreen, openMail }, { input }) => {
    const [head = "", ...rest] = input.path
      .replace(/^https?:\/\/[^/]+/, "")
      .split(/[?#]/, 1)
      .join("")
      .split("/")
      .filter(Boolean)
      .map(decodeURIComponent);
    if (head === "calendar") return showScreen.run({ input: { screen: "calendar" } });
    if (head === "settings") {
      return showScreen.run({ input: { screen: "settings", tab: rest[0], part: rest[1] } });
    }
    await showBox.run({ input: { box: rest[0] ?? "all" } });
    if (rest[1]) await openMail.run({ input: { id: rest[1] } });

    return "mail" as const;
  },
});

export const actOnMail = operation({
  label: "native.act",
  input: z.object({
    action: z.enum(["archive", "trash", "spam", "star", "move"]),
    to: z.string().optional(),
  }),
  depends: {
    place: place.atScope.controller,
    shown: shown.atScope.controller,
    hopes: hopes.atScope.controller,
    hopeAct,
    forget,
    showBox,
  },
  run: async ({ place, shown, hopes, hopeAct, forget, showBox }, { input }) => {
    const { box } = place.get();
    const message = shown.get().message;
    if (!message) return "nothing" as const;

    const ids = [message.id];
    if (input.action !== "star") {
      const going = hopeAct.run({ input: { ids, box, ...input } });
      await showBox.run({ input: { box } });
      return going;
    }
    const on = hopes.get().starred[message.id] ?? message.starred;
    const out = await hopeAct.run({ input: { ids, box, action: on ? "unstar" : "star" } });
    const now = shown.get();
    if (out === "done" && now.message?.id === message.id) {
      shown.set({ ...now, message: { ...now.message, starred: !on } });
    }
    forget.run({ input: { ids } });
    return out;
  },
});

export const leaveUnread = operation({
  label: "native.leaveUnread",
  depends: {
    place: place.atScope.controller,
    shown: shown.atScope.controller,
    hopeMark,
    showBox,
  },
  run: async ({ place, shown, hopeMark, showBox }) => {
    const id = shown.get().message?.id;
    if (!id) return "nothing" as const;

    const going = hopeMark.run({ input: { ids: [id], unread: true } });
    await showBox.run({ input: { box: place.get().box } });
    return going;
  },
});

const accounts = mailBoard.accounts.where({});

const accountOf = (id: string) => id.slice(0, id.indexOf(":"));

const othersOf = (message: Opened, list: readonly { id: string; email: string }[]) => {
  const own = list.find((a) => a.id === accountOf(message.id))?.email ?? "";
  const skip = new Set([own, message.alias, message.from.address].map((a) => a.toLowerCase()));
  const all = new Set([...message.to, ...message.cc].map((p) => p.address));
  return [...all].filter((a) => !skip.has(a.toLowerCase())).join(", ");
};

export const answerMail = operation({
  label: "native.answer",
  input: z.object({ mode: z.enum(["reply", "all", "forward", "new"]) }),
  depends: { shown: shown.atScope.controller, accounts, startDraft },
  run: ({ shown, accounts, startDraft }, { input }) => {
    const { mode } = input;
    const list = accounts.get();
    if (mode === "new") {
      const account = list[0]?.id ?? "";
      startDraft.run({ input: { mode, account, reply: "", to: "", cc: "", subject: "" } });
      return "started" as const;
    }
    const message = shown.get().message;
    if (!message) return "nothing" as const;

    const { id, subject, from } = message;
    const others = othersOf(message, list);
    const sides = {
      reply: { to: from.address, cc: "" },
      all: { to: from.address, cc: others },
      forward: { to: "", cc: "" },
    };
    if (mode === "all" && !others) return "nobody" as const;

    startDraft.run({ input: { mode, account: accountOf(id), reply: id, subject, ...sides[mode] } });
    return "started" as const;
  },
});

export const step = operation({
  label: "native.step",
  input: z.object({ by: z.number() }),
  depends: { place: place.atScope.controller, order: order.atScope.controller, openMail },
  run: async ({ place, order, openMail }, { input }) => {
    const ids = order.get();
    const at = ids.indexOf(place.get().id);
    const to = Math.max(0, Math.min(ids.length - 1, input.by === -Infinity ? 0 : at + input.by));
    const id = ids[to];
    if (!id || id === place.get().id) return "still" as const;

    await openMail.run({ input: { id } });
    return "moved" as const;
  },
});

export const stepThread = operation({
  label: "native.stepThread",
  input: z.object({ by: z.number().int() }),
  depends: { shown: shown.atScope.controller, openMail },
  run: async ({ shown, openMail }, { input }) => {
    const message = shown.get().message;
    const at = message?.thread.findIndex((t) => t.id === message.id) ?? -1;
    const next = at < 0 ? undefined : message?.thread[at + input.by];
    if (!next) return "still" as const;

    await openMail.run({ input: { id: next.id } });
    return "moved" as const;
  },
});

export const writing = operation({
  label: "native.writing",
  depends: { draft: draft.atScope.controller },
  run: ({ draft }) => draft.get().phase !== "closed",
});

const fresh = tag<number>({ label: "native.fresh", default: 30_000 });

export const places = capsule({
  label: "native.places",
  config: { fresh },
  exports: { place, shown, order },
  hooks: {
    async start({ config, next, load, run, closing, clock }) {
      await next();
      const asked = load(mailBoard.goto, {
        role: "state",
        explain: "Where an agent asked the app to show",
      });
      let seen = 0;
      const go = () => {
        const { to, at } = asked.get();
        if (!to || at <= seen) return;
        seen = at;
        if (clock.currentTimeMillis() - at > config.fresh) return;
        void run(
          goTo,
          { input: { path: to } },
          { role: "handler", explain: "Shows what an agent asked for" },
        );
      };
      closing.addEventListener("abort", asked.watch(go));

      go();
    },
  },
});
