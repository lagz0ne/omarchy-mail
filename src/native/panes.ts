import { data, operation } from "@tinkered/core";
import { z } from "zod/mini";

import { layout, moveAccount, railOpen, saveLayout, saveOrder, toggleRail } from "@/ui";
import { fold, limits } from "@/ui/drag";

import { accounts, boundsOf, seats } from "./rows";

const pane = z.enum(["rail", "list"]);

export const held = data<{ readonly pane: string; readonly x: number; readonly w: number }>({
  label: "panes.held",
  initial: { pane: "", x: 0, w: 0 },
});

const resetPane = operation({
  label: "panes.reset",
  input: z.object({ pane }),
  depends: { layout, saveLayout },
  run: ({ layout, saveLayout }, { input }) =>
    saveLayout.run({ input: { ...layout, [input.pane]: input.pane === "rail" ? 168 : 400 } }),
});

const lastGrab = data({ label: "panes.lastGrab", initial: { pane: "", at: 0 } });

export const grabPane = operation({
  label: "panes.grab",
  input: z.object({ pane, x: z.number() }),
  depends: {
    held: held.atScope.controller,
    lastGrab: lastGrab.atScope.controller,
    layout,
    railOpen,
    fold,
    resetPane,
  },
  run: ({ held, lastGrab, layout, railOpen, fold, resetPane }, { input, clock }) => {
    const at = clock.currentTimeMillis();
    const twice = lastGrab.get().pane === input.pane && at - lastGrab.get().at < 400;
    lastGrab.set({ pane: input.pane, at });
    if (twice) return resetPane.run({ input: { pane: input.pane } })[input.pane];

    const shut = input.pane === "rail" && !railOpen;
    held.set({ ...input, w: shut ? fold.shut : layout[input.pane] });
    return held.get().w;
  },
});

export const dragPane = operation({
  label: "panes.drag",
  input: z.object({ pane, x: z.number() }),
  depends: {
    held: held.atScope.controller,
    layout: layout.atScope.controller,
    railOpen,
    fold,
    limits,
    toggleRail,
  },
  run: async ({ held, layout, railOpen, fold, limits, toggleRail }, { input }) => {
    const { pane, x } = input;
    const from = held.get();
    if (from.pane !== pane) return 0;

    const width = from.w + x - from.x;
    const folds = pane === "rail" && width < fold.below;
    if (pane === "rail" && folds === railOpen) await toggleRail.run();
    if (folds) return 0;

    const [min, max] = limits[pane];
    const next = Math.min(max, Math.max(min, width));
    layout.set({ ...layout.get(), [pane]: next });
    return next;
  },
});

export const dropPane = operation({
  label: "panes.drop",
  depends: { held: held.atScope.controller, layout, saveLayout },
  run: ({ held, layout, saveLayout }) => {
    held.set({ pane: "", x: 0, w: 0 });
    return saveLayout.run({ input: layout });
  },
});

const idle = { id: "", y: 0, moved: false };

export const carried = data({ label: "panes.carried", initial: idle });

export const grabAccount = operation({
  label: "panes.grabAccount",
  input: z.object({ id: z.string(), y: z.number() }),
  depends: { carried: carried.atScope.controller },
  run: ({ carried }, { input }) => {
    carried.set({ ...input, moved: false });
    return input.id;
  },
});

const slack = 5;

export const dragAccount = operation({
  label: "panes.dragAccount",
  input: z.object({ y: z.number() }),
  depends: {
    carried: carried.atScope.controller,
    accounts: accounts({}),
    seats,
    boundsOf,
    moveAccount,
  },
  run: ({ carried, accounts, seats, boundsOf, moveAccount }, { input: { y } }) => {
    const now = carried.get();
    if (!now.id || (!now.moved && Math.abs(y - now.y) < slack)) return "still" as const;
    if (!now.moved) carried.set({ ...now, moved: true });

    const ids = accounts.get().map((a) => a.id);
    const from = ids.indexOf(now.id);
    const to = ids.findIndex((id, i) => {
      const box = boundsOf.run({ input: { id: seats.accounts.get(id)?.id } });
      if (!box || i === from) return false;
      const half = box.y + box.height / 2;
      return i < from ? y < half && y >= box.y : y > half && y <= box.y + box.height;
    });
    if (to < 0) return "still" as const;

    const order = ids.filter((id) => id !== now.id);
    order.splice(to, 0, now.id);
    moveAccount.run({ input: { order } });
    return "moved" as const;
  },
});

export const dropAccount = operation({
  label: "panes.dropAccount",
  depends: { carried: carried.atScope.controller, saveOrder },
  run: ({ carried, saveOrder }) => {
    const { moved } = carried.get();
    carried.set(idle);
    if (moved) saveOrder.run();
    return moved;
  },
});
