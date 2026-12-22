import { data, operation, tag } from "@tinkered/core";
import { z } from "zod";

import { mailBoard } from "@/mail/contract";
import { hideLinkMenu, linkMenu } from "@/mail/links";
import { hidePeek } from "@/mail/peek";
import { openPalette, paletteOpen, toggleRail, toggleWide, wide } from "@/ui";

import {
  actOnMail,
  answerMail,
  leaveUnread,
  openMail,
  place,
  showBox,
  step,
  stepThread,
  writing,
} from "./place";
import { boxes } from "./rows";

const lastG = data({ label: "native.lastG", initial: 0 });

const twiceWithin = tag<number>({ label: "native.twiceWithin", default: 500 });

const accounts = mailBoard.accounts.where({});

const showNth = operation({
  label: "native.showNth",
  input: z.object({ n: z.number().int() }),
  depends: { boxes: boxes({}), accounts, showBox },
  run: async ({ boxes, accounts, showBox }, { input }) => {
    const shown = boxes.get().filter((f) => f.shown);
    const own = accounts.get().flatMap((a) => shown.filter((f) => f.account === a.id));
    const box = ["all", ...own.map((f) => f.box)][input.n - 1];
    if (!box) return "none" as const;

    await showBox.run({ input: { box } });
    return "done" as const;
  },
});

const chord = operation({
  label: "native.chord",
  input: z.object({ key: z.string(), ctrl: z.boolean() }),
  depends: { openPalette, toggleRail, showNth },
  run: async ({ openPalette, toggleRail, showNth }, { input }) => {
    const { key, ctrl } = input;
    if (/^[1-9]$/.test(key)) return showNth.run({ input: { n: Number(key) } });
    if (ctrl && key === "k") openPalette.run({ input: { open: true } });
    else if (ctrl && key === "\\") await toggleRail.run();
    else return "none" as const;
    return "done" as const;
  },
});

const back = operation({
  label: "native.back",
  depends: {
    place: place.atScope.controller,
    menu: linkMenu.atScope.controller,
    wide: wide.atScope.controller,
    hideLinkMenu,
    toggleWide,
    showBox,
  },
  run: async ({ place, menu, wide, hideLinkMenu, toggleWide, showBox }) => {
    if (menu.get().url) hideLinkMenu.run();
    else if (wide.get()) await toggleWide.run();
    else await showBox.run({ input: { box: place.get().box } });
  },
});

const pressG = operation({
  label: "native.pressG",
  depends: { lastG: lastG.atScope.controller, twiceWithin, step },
  run: async ({ lastG, twiceWithin, step }, { clock }) => {
    const now = clock.currentTimeMillis();
    const twice = now - lastG.get() < twiceWithin;
    lastG.set(twice ? 0 : now);
    if (twice) await step.run({ input: { by: -Infinity } });
  },
});

const showImages = operation({
  label: "native.showImages",
  depends: { place: place.atScope.controller, openMail },
  run: async ({ place, openMail }) => {
    const { id } = place.get();
    if (id) await openMail.run({ input: { id, images: true } });
  },
});

const showPalette = operation({
  label: "native.showPalette",
  depends: { openPalette },
  run: ({ openPalette }) => openPalette.run({ input: { open: true } }),
});

type Table<T> = Readonly<Record<string, T>>;

const steps = tag<Table<number>>({
  label: "keys.steps",
  default: { j: 1, down: 1, k: -1, up: -1, G: Infinity },
});

const threads = tag<Table<number>>({ label: "keys.threads", default: { "[": -1, "]": 1 } });

const answers = tag<Table<"new" | "reply" | "all" | "forward">>({
  label: "keys.answers",
  default: { c: "new", r: "reply", a: "all", F: "forward" },
});

const actions = tag<Table<"archive" | "trash" | "spam" | "star">>({
  label: "keys.actions",
  default: { e: "archive", "#": "trash", "!": "spam", s: "star" },
});

const plain = tag<
  Table<"back" | "pressG" | "showPalette" | "leaveUnread" | "toggleWide" | "showImages">
>({
  label: "keys.plain",
  default: {
    escape: "back",
    g: "pressG",
    "/": "showPalette",
    u: "leaveUnread",
    f: "toggleWide",
    i: "showImages",
  },
});

const pressMail = operation({
  label: "native.pressMail",
  input: z.object({ key: z.string() }),
  depends: { threads, answers, actions, stepThread, answerMail, actOnMail },
  run: async ({ threads, answers, actions, stepThread, answerMail, actOnMail }, { input }) => {
    const by = threads[input.key];
    const mode = answers[input.key];
    const action = actions[input.key];
    if (by) await stepThread.run({ input: { by } });
    else if (mode) answerMail.run({ input: { mode } });
    else if (action) await actOnMail.run({ input: { action } });
    else return "none" as const;
    return "done" as const;
  },
});

const pressPlain = operation({
  label: "native.pressPlain",
  input: z.object({ key: z.string() }),
  depends: {
    plain,
    steps,
    step,
    pressMail,
    back,
    pressG,
    showPalette,
    leaveUnread,
    toggleWide,
    showImages,
  },
  run: async ({ plain, steps, step, pressMail, ...acts }, { input }) => {
    const { key } = input;
    const by = steps[key];
    const name = plain[key];
    if (by) await step.run({ input: { by } });
    else if (name) await acts[name].run();
    else return pressMail.run({ input: { key } });
    return "done" as const;
  },
});

export const press = operation({
  label: "native.press",
  input: z.object({
    key: z.string(),
    char: z.string(),
    ctrl: z.boolean(),
    alt: z.boolean(),
  }),
  depends: { palette: paletteOpen.atScope.controller, writing, chord, pressPlain, hidePeek },
  run: async ({ palette, writing, chord, pressPlain, hidePeek }, { input }) => {
    hidePeek.run();
    const { key, char, ctrl, alt } = input;
    if (palette.get()) return "palette" as const;
    if (ctrl || alt) return chord.run({ input: { key, ctrl } });
    if (writing.run()) return "typing" as const;

    return pressPlain.run({ input: { key: char || key } });
  },
});
