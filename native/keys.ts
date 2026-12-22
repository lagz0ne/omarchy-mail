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

export const press = operation({
  label: "native.press",
  input: z.object({
    key: z.string(),
    char: z.string(),
    ctrl: z.boolean(),
    alt: z.boolean(),
  }),
  depends: {
    lastG: lastG.atScope.controller,
    place: place.atScope.controller,
    palette: paletteOpen.atScope.controller,
    menu: linkMenu.atScope.controller,
    wide: wide.atScope.controller,
    twiceWithin,
    folders,
    accounts,
    openPalette,
    hideLinkMenu,
    toggleRail,
    toggleWide,
    actOnMail,
    answerMail,
    leaveUnread,
    openMail,
    showBox,
    step,
    stepThread,
    writing,
  },
  run: async (deps, { input, clock }) => {
    const { key, ctrl, alt } = input;
    const char = input.char || key;
    if (deps.palette.get()) return "palette" as const;
    if (ctrl && key === "k") {
      deps.openPalette.run({ input: { open: true } });
      return "done" as const;
    }
    if (ctrl && key === "\\") {
      await deps.toggleRail.run();
      return "done" as const;
    }
    if ((ctrl || alt) && /^[1-9]$/.test(key)) {
      const list = deps.accounts.get();
      const shown = deps.folders.get().filter((f) => f.shown);
      const boxes = [
        "all",
        ...list.flatMap((a) => shown.filter((f) => f.account === a.id).map(boxOf)),
      ];
      const box = boxes[Number(key) - 1];
      if (box) await deps.showBox.run({ input: { box } });

      return "done" as const;
    }
    if (ctrl || alt || deps.writing.run()) return "typing" as const;
    if (key === "escape") {
      if (deps.menu.get().url) deps.hideLinkMenu.run();
      else if (deps.wide.get()) await deps.toggleWide.run();
      else await deps.showBox.run({ input: { box: deps.place.get().box } });
      return "done" as const;
    }
    if (char === "g") {
      const now = clock.currentTimeMillis();
      const twice = now - deps.lastG.get() < deps.twiceWithin;
      deps.lastG.set(twice ? 0 : now);
      if (twice) await deps.step.run({ input: { by: -Infinity } });
      return "done" as const;
    }

    const acts: Record<string, () => unknown> = {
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
      i: () => {
        const { id } = deps.place.get();
        return id ? deps.openMail.run({ input: { id, images: true } }) : null;
      },
      "[": () => deps.stepThread.run({ input: { by: -1 } }),
      "]": () => deps.stepThread.run({ input: { by: 1 } }),
    };
    const act = acts[char];
    if (!act) return "none" as const;

    await act();
    return "done" as const;
  },
});
