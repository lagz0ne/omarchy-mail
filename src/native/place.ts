import { capsule, data, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi, mailBoard, type Opened } from "@/mail/contract";
import { hopeAct, hopeMark, forget, hopes } from "@/mail/hope";
import { hidePeek } from "@/mail/peek";
import { arm, armed, draft, startDraft } from "@/ui";

import { composeTo } from "./mailto";
import { follow, lines, rows } from "./rows";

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
    tab: z.optional(z.string()),
    part: z.optional(z.string()),
  }),
  depends: { place: place.atScope.controller, shown: shown.atScope.controller },
  run: ({ place, shown }, { input }) => {
    const { screen, tab = "accounts", part = "theme" } = input;
    place.set({ ...place.get(), screen, tab, part, id: "", images: false });
    shown.set(nothing);
    return input.screen;
  },
});

const receive = operation({
  label: "native.receive",
  input: z.object({ id: z.string(), images: z.boolean(), out: z.custom<Answer>() }),
  depends: { place: place.atScope.controller, shown: shown.atScope.controller },
  run: ({ place, shown }, { input }) => {
    const { id, images, out } = input;
    const now = place.get();
    if (now.id !== id || now.images !== images) return "moved" as const;

    if (!out) shown.set({ id, state: "failed", message: null });
    else if (out.kind === "gone") shown.set({ id, state: "gone", message: null });
    else shown.set({ id, state: "ready", message: out });
    return out?.kind ?? ("failed" as const);
  },
});

type Answer = Opened | { readonly kind: "gone" } | null;

export const openMail = operation({
  label: "native.openMail",
  input: z.object({ id: z.string(), images: z.optional(z.boolean()) }),
  depends: {
    place: place.atScope.controller,
    shown: shown.atScope.controller,
    open: mailApi["mail.open"],
    invalidate: mailBoard.invalidate,
    receive,
    follow,
    hidePeek,
  },
  run: async ({ place, shown, open, invalidate, receive, follow, hidePeek }, { input }) => {
    hidePeek.run();
    const { id, images = false } = input;
    place.set({ ...place.get(), screen: "mail", id, images });
    const keep = shown.get().message;
    const same = keep?.id === input.id;
    shown.set({ id: input.id, state: "loading", message: same ? keep : null });

    const at = follow.run({ input: { id } });
    const out = await open.run({ input: { id, images } }).catch(() => null);
    const got = receive.run({ input: { id, images, out } });
    if (got === "moved") return got;

    if (at === "absent") follow.run({ input: { id } });
    await invalidate.run({ input: { messages: {}, folders: {} } });
    return got;
  },
});

export const goTo = operation({
  label: "native.goTo",
  input: z.object({ path: z.string() }),
  depends: { showBox, showScreen, openMail, composeTo },
  run: async ({ showBox, showScreen, openMail, composeTo }, { input }) => {
    const link = /^\/compose\?mailto=(.+)$/.exec(input.path)?.[1];
    if (link) return composeTo.run({ input: { url: decodeURIComponent(link) } });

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
    to: z.optional(z.string()),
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

const othersOf = operation({
  label: "native.othersOf",
  input: z.custom<Opened>(),
  depends: { accounts },
  run: ({ accounts }, { input: message }) => {
    const owner = message.id.slice(0, message.id.indexOf(":"));
    const own = accounts.get().find((a) => a.id === owner)?.email ?? "";
    const skip = new Set([own, message.alias, message.from.address].map((a) => a.toLowerCase()));
    const all = new Set([...message.to, ...message.cc].map((p) => p.address));
    return { owner, others: [...all].filter((a) => !skip.has(a.toLowerCase())).join(", ") };
  },
});

export const answerMail = operation({
  label: "native.answer",
  input: z.object({ mode: z.enum(["reply", "all", "forward", "new"]) }),
  depends: { shown: shown.atScope.controller, accounts, startDraft, othersOf },
  run: ({ shown, accounts, startDraft, othersOf }, { input }) => {
    const { mode } = input;
    if (mode === "new") {
      const account = accounts.get()[0]?.id ?? "";
      startDraft.run({ input: { mode, account, reply: "", to: "", cc: "", subject: "" } });
      return "started" as const;
    }
    const message = shown.get().message;
    if (!message) return "nothing" as const;

    const { id, subject, from } = message;
    const { owner, others } = othersOf.run({ input: message });
    const sides = {
      reply: { to: from.address, cc: "" },
      all: { to: from.address, cc: others },
      forward: { to: "", cc: "" },
    };
    if (mode === "all" && !others) return "nobody" as const;

    startDraft.run({ input: { mode, account: owner, reply: id, subject, ...sides[mode] } });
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

export const actOnGroup = operation({
  label: "native.actOnGroup",
  input: z.object({
    ids: z.array(z.string()),
    box: z.string(),
    action: z.enum(["archive", "trash"]),
  }),
  depends: { place: place.atScope.controller, hopeAct, showBox },
  run: async ({ place, hopeAct, showBox }, { input }) => {
    const { ids, box } = input;
    const going = hopeAct.run({ input });
    if (ids.includes(place.get().id)) await showBox.run({ input: { box } });
    return going;
  },
});

const sureFor = tag<number>({ label: "native.sureFor", default: 4_000 });

export const armBriefly = operation({
  label: "native.armBriefly",
  input: z.object({ key: z.string() }),
  depends: { armed: armed.atScope.controller, arm, sureFor },
  run: async ({ armed, arm, sureFor }, { input, clock }) => {
    arm.run({ input });
    await clock.sleep(sureFor);
    if (armed.get() !== input.key) return "moved" as const;

    arm.run({ input: { key: "" } });
    return "expired" as const;
  },
});

export const nearGroup = data<string>({ label: "native.nearGroup", initial: "" });

export const moving = data<string>({ label: "native.moving", initial: "" });

export const flipTrust = operation({
  label: "native.flipTrust",
  depends: {
    shown: shown.atScope.controller,
    place: place.atScope.controller,
    trust: mailApi["image.trust"],
    openMail,
  },
  run: async ({ shown, place, trust, openMail }) => {
    const { message } = shown.get();
    if (!message) return "nothing" as const;

    const { id, domain, trusted } = message;
    await trust.run({ input: { domain, trust: !trusted } });
    return openMail.run({ input: { id, images: place.get().images } });
  },
});

export const stepThread = operation({
  label: "native.stepThread",
  input: z.object({ by: z.int() }),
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

export const field = data({ label: "native.field", initial: "" });

export const enterField = operation({
  label: "native.enterField",
  input: z.object({ id: z.string() }),
  depends: { field: field.atScope.controller },
  run: ({ field }, { input }) => field.set(input.id),
});

export const leaveField = operation({
  label: "native.leaveField",
  input: z.object({ id: z.string() }),
  depends: { field: field.atScope.controller },
  run: ({ field }, { input }) => {
    if (field.get() === input.id) field.set("");
  },
});

export const writing = operation({
  label: "native.writing",
  depends: { draft: draft.atScope.controller, field: field.atScope.controller },
  run: ({ draft, field }) => draft.get().phase !== "closed" || field.get() !== "",
});

const fresh = tag<number>({ label: "native.fresh", default: 30_000 });

export const places = capsule({
  label: "native.places",
  config: { fresh },
  exports: { place, shown, order },
  hooks: {
    async start({ config, next, load, run, session, closing, clock }) {
      await next();
      const asked = load(mailBoard.goto, {
        role: "state",
        explain: "Where an agent asked the app to show",
      });
      const why = { role: "state", explain: "The rows on screen, for the keys to walk" } as const;
      const reads = session({}, why);
      const at = load(place, why);
      const gone = load(hopes, why);
      const listed = load(lines, why);
      const walk = load(order, why);
      const open: { box: string; drop: (() => void) | null } = { box: "", drop: null };
      const list = () => {
        const { box } = at.get();
        const now = reads.resolve(rows({ box }));
        if (open.box !== box) {
          open.drop?.();
          open.drop = now.watch(list);
          open.box = box;
        }

        const { away } = gone.get();
        const ids = now.get().items.map((i) => (i.kind === "row" ? i.row.id : ""));
        const left = ids.filter((id) => id && !away[id]);

        if (ids.join() !== listed.get().join()) listed.set(ids);
        if (left.join() !== walk.get().join()) walk.set(left);
      };
      const typed = load(field, { role: "state", explain: "The field being typed in" });
      closing.addEventListener("abort", at.watch(list));
      closing.addEventListener(
        "abort",
        at.watch(() => typed.set("")),
      );
      closing.addEventListener("abort", gone.watch(list));
      closing.addEventListener("abort", () => open.drop?.());
      list();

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
