import { operation, resource } from "@tinkered/core";
import { z } from "zod";

import { mailBoard } from "@/mail/contract";
import { themeApi, themeBoard } from "@/theme/contract";
import { openPalette, paletteAt, paletteQuery, toggleRail } from "@/ui";

import type { IconName } from "./parts";
import { goTo } from "./place";
import { boxes } from "./rows";

type Item = {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly path?: string;
  readonly theme?: string;
};

const always: readonly Item[] = [
  { id: "calendar", label: "Calendar", icon: "Calendar", path: "/calendar" },
  { id: "settings", label: "Settings", icon: "Gear", path: "/settings/accounts" },
  { id: "rail", label: "Fold the sidebar", icon: "Panel" },
];

export const picks = resource({
  label: "native.picks",
  config: {},
  depends: () => ({
    query: paletteQuery,
    at: paletteAt,
    accounts: mailBoard.accounts.where({}),
    boxes: boxes({}),
    themes: themeBoard.themes.where({}),
  }),
  factory: ({ query, at, accounts, boxes, themes }) => {
    const wanted = query.trim();
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const rest: readonly Item[] = [
      { id: "all", label: "All inboxes", icon: "Stack", path: "/box/all" },
      ...boxes.get().map((f): Item => {
        const email = accounts.get().find((a) => a.id === f.account)?.email ?? "";
        return {
          id: `box:${f.box}`,
          label: `${f.title} · ${email}`,
          icon: f.icon,
          path: `/box/${encodeURIComponent(f.box)}`,
        };
      }),
      ...always,
      ...themes.get().map((t): Item => ({
        id: `theme:${t.name}`,
        label: `Theme: ${t.title}`,
        icon: "Swatch",
        theme: t.name,
      })),
    ];
    const search: readonly Item[] = wanted
      ? [
          {
            id: "search",
            label: `Search mail for “${wanted}”`,
            icon: "Search",
            path: `/box/${encodeURIComponent(`search:${wanted}`)}`,
          },
        ]
      : [];
    const fits = rest.filter((i) => words.every((w) => i.label.toLowerCase().includes(w)));
    const items = [...search, ...fits].slice(0, 12);

    return { items, chosen: Math.min(at, Math.max(0, items.length - 1)) };
  },
});

export const typeQuery = operation({
  label: "native.typeQuery",
  input: z.object({ text: z.string() }),
  depends: { query: paletteQuery.atScope.controller, at: paletteAt.atScope.controller },
  run: ({ query, at }, { input }) => {
    query.set(input.text);
    at.set(0);
  },
});

export const movePick = operation({
  label: "native.movePick",
  input: z.object({ by: z.number().int() }),
  depends: { picks: picks({}), at: paletteAt.atScope.controller },
  run: ({ picks, at }, { input }) => {
    const { items, chosen } = picks.get();
    at.set(Math.max(0, Math.min(items.length - 1, chosen + input.by)));
  },
});

export const pickItem = operation({
  label: "native.pickItem",
  input: z.object({ at: z.number().int() }),
  depends: {
    picks: picks({}),
    openPalette,
    goTo,
    toggleRail,
    choose: themeApi["theme.choose"],
  },
  run: async ({ picks, openPalette, goTo, toggleRail, choose }, { input }) => {
    const item = picks.get().items[input.at];
    openPalette.run({ input: { open: false } });
    if (!item) return "none" as const;

    if (item.path) await goTo.run({ input: { path: item.path } });
    else if (item.theme) await choose.run({ input: { name: item.theme } });
    else await toggleRail.run();
    return "done" as const;
  },
});
