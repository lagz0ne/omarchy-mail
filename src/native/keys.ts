import { data, operation, tag } from "@tinkered/core";
import { z } from "zod";

import { mailBoard } from "@/mail/contract";
import { hideLinkMenu, linkMenu } from "@/mail/links";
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
import { boxOf } from "./rail";

const lastG = data({ label: "native.lastG", initial: 0 });

const twiceWithin = tag<number>({ label: "native.twiceWithin", default: 500 });

const folders = mailBoard.folders.where({});

const accounts = mailBoard.accounts.where({});

const showNth = operation({
  label: "native.showNth",
  input: z.object({ n: z.number().int() }),
  depends: { folders, accounts, showBox },
  run: async ({ folders, accounts, showBox }, { input }) => {
    const shown = folders.get().filter((f) => f.shown);
    const boxes = accounts.get().flatMap((a) => shown.filter((f) => f.account === a.id).map(boxOf));
    const box = ["all", ...boxes][input.n - 1];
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

export const press = operation({
  label: "native.press",
  input: z.object({
    key: z.string(),
    char: z.string(),
    ctrl: z.boolean(),
    alt: z.boolean(),
  }),
  depends: {
    palette: paletteOpen.atScope.controller,
    openPalette,
    toggleWide,
    actOnMail,
    answerMail,
    leaveUnread,
    step,
    stepThread,
    writing,
    chord,
    back,
    pressG,
    showImages,
  },
  run: async (deps, { input }) => {
    const { key, ctrl, alt } = input;
    if (deps.palette.get()) return "palette" as const;
    if (ctrl || alt) return deps.chord.run({ input: { key, ctrl } });
    if (deps.writing.run()) return "typing" as const;

    const acts: Record<string, () => unknown> = {
      escape: () => deps.back.run(),
      g: () => deps.pressG.run(),
      j: () => deps.step.run({ input: { by: 1 } }),
      down: () => deps.step.run({ input: { by: 1 } }),
      k: () => deps.step.run({ input: { by: -1 } }),
      up: () => deps.step.run({ input: { by: -1 } }),
      G: () => deps.step.run({ input: { by: Infinity } }),
      "/": () => deps.openPalette.run({ input: { open: true } }),
      c: () => deps.answerMail.run({ input: { mode: "new" } }),
      r: () => deps.answerMail.run({ input: { mode: "reply" } }),
      a: () => deps.answerMail.run({ input: { mode: "all" } }),
      F: () => deps.answerMail.run({ input: { mode: "forward" } }),
      e: () => deps.actOnMail.run({ input: { action: "archive" } }),
      "#": () => deps.actOnMail.run({ input: { action: "trash" } }),
      "!": () => deps.actOnMail.run({ input: { action: "spam" } }),
      s: () => deps.actOnMail.run({ input: { action: "star" } }),
      u: () => deps.leaveUnread.run(),
      f: () => deps.toggleWide.run(),
      i: () => deps.showImages.run(),
      "[": () => deps.stepThread.run({ input: { by: -1 } }),
      "]": () => deps.stepThread.run({ input: { by: 1 } }),
    };
    const act = acts[input.char || key];
    if (!act) return "none" as const;

    await act();
    return "done" as const;
  },
});
