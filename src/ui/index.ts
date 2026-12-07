import { capsule, data, operation, tag } from "@tinkered/core";
import { z } from "zod";

export type Memory = {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
};

const memory = tag<Memory | null>({ label: "ui.memory", default: null });

const railKey = tag<string>({ label: "ui.railKey", default: "mail.rail" });

const shutKey = tag<string>({ label: "ui.shutKey", default: "mail.shut" });

const orderKey = tag<string>({ label: "ui.orderKey", default: "mail.order" });

const groupKey = tag<string>({ label: "ui.groupKey", default: "mail.group" });

export const groupings = ["day", "week", "month", "sender", "off"] as const;

const groupShape = z.enum(groupings);

export type Grouping = z.infer<typeof groupShape>;

export const grouping = data<Grouping>({ label: "ui.grouping", initial: "day" });

const stackKey = tag<string>({ label: "ui.stackKey", default: "mail.stack" });

export const stacked = data({ label: "ui.stacked", initial: true });

export const setStacked = operation({
  label: "ui.setStacked",
  input: z.object({ on: z.boolean() }),
  depends: { kept: stacked.atScope.controller, memory, stackKey },
  run: ({ kept, memory, stackKey }, { input }) => {
    kept.set(input.on);
    memory?.setItem(stackKey, input.on ? "on" : "off");
    return input.on;
  },
});

export const look = data<{
  readonly theme: string;
  readonly font: string;
  readonly group: string;
  readonly stack: string;
}>({
  label: "ui.look",
  initial: { theme: "", font: "", group: "", stack: "" },
});

export const tryLook = operation({
  label: "ui.tryLook",
  input: z.object({
    theme: z.string().optional(),
    font: z.string().optional(),
    group: z.string().optional(),
    stack: z.string().optional(),
  }),
  depends: { seen: look.atScope.controller },
  run: ({ seen }, { input }) => {
    const next = { theme: "", font: "", group: "", stack: "", ...input };
    seen.set(next);
    return next;
  },
});

export const setGrouping = operation({
  label: "ui.setGrouping",
  input: z.object({ by: groupShape }),
  depends: { kept: grouping.atScope.controller, memory, groupKey },
  run: ({ kept, memory, groupKey }, { input }) => {
    kept.set(input.by);
    memory?.setItem(groupKey, input.by);
    return input.by;
  },
});

export const railOpen = data({ label: "ui.railOpen", initial: true });

export const shutAccounts = data<readonly string[]>({ label: "ui.shutAccounts", initial: [] });

export const foldersEdited = data<string>({ label: "ui.foldersEdited", initial: "" });

export const editFolders = operation({
  label: "ui.editFolders",
  input: z.object({ account: z.string() }),
  depends: { edited: foldersEdited.atScope.controller },
  run: ({ edited }, { input }) => {
    const next = edited.get() === input.account ? "" : input.account;
    edited.set(next);
    return next;
  },
});

export const accountOrder = data<readonly string[]>({ label: "ui.accountOrder", initial: [] });

const layoutKey = tag<string>({ label: "ui.layoutKey", default: "mail.layout" });

const widths = tag<{
  readonly rail: readonly [number, number];
  readonly list: readonly [number, number];
}>({
  label: "ui.widths",
  default: { rail: [140, 360], list: [260, 640] },
});

const host = tag<Window | null>({ label: "ui.window", default: null });

export const paletteOpen = data({ label: "ui.paletteOpen", initial: false });

export const paletteQuery = data({ label: "ui.paletteQuery", initial: "" });

export const paletteAt = data({ label: "ui.paletteAt", initial: 0 });

export const openPalette = operation({
  label: "ui.openPalette",
  input: z.object({ open: z.boolean() }),
  depends: {
    open: paletteOpen.atScope.controller,
    query: paletteQuery.atScope.controller,
    at: paletteAt.atScope.controller,
  },
  run: ({ open, query, at }, { input }) => {
    open.set(input.open);
    query.set("");
    at.set(0);
    return input.open;
  },
});

export const leave = operation({
  label: "ui.leave",
  input: z.object({ url: z.string(), away: z.boolean() }),
  depends: { host },
  run: ({ host }, { input }) => {
    if (!host) return "nowhere" as const;
    if (input.away) host.open(input.url, "_blank", "noopener");
    else host.location.assign(input.url);
    return "left" as const;
  },
});

export const layout = data({ label: "ui.layout", initial: { rail: 168, list: 400 } });

const layoutShape = z.object({ rail: z.number(), list: z.number() });

export const saveLayout = operation({
  label: "ui.saveLayout",
  input: layoutShape,
  depends: { kept: layout.atScope.controller, memory, layoutKey, widths },
  run: ({ kept, memory, layoutKey, widths }, { input }) => {
    const [railMin, railMax] = widths.rail;
    const [listMin, listMax] = widths.list;
    const next = {
      rail: Math.round(Math.min(railMax, Math.max(railMin, input.rail))),
      list: Math.round(Math.min(listMax, Math.max(listMin, input.list))),
    };

    kept.set(next);
    memory?.setItem(layoutKey, JSON.stringify(next));
    return next;
  },
});

const jsonOf = z.string().transform((text, ctx): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    ctx.addIssue({ code: "custom", message: "not JSON" });
    return z.NEVER;
  }
});

const idList = jsonOf.pipe(z.array(z.string())).catch([]);

export const toggleAccount = operation({
  label: "ui.toggleAccount",
  input: z.object({ id: z.string() }),
  depends: { shut: shutAccounts.atScope.controller, memory, shutKey },
  run: ({ shut, memory, shutKey }, { input }) => {
    const was = shut.get();
    const open = was.includes(input.id);
    const next = open ? was.filter((id) => id !== input.id) : [...was, input.id];

    shut.set(next);
    memory?.setItem(shutKey, JSON.stringify(next));
    return open;
  },
});

const flipRail = operation({
  label: "ui.flipRail",
  depends: { rail: railOpen.atScope.controller, memory, railKey, host },
  run: async ({ rail, memory, railKey, host }) => {
    const open = !rail.get();
    rail.set(open);
    memory?.setItem(railKey, open ? "open" : "closed");
    await new Promise<void>((done) => (host ? host.setTimeout(done, 0) : done()));
    return open;
  },
});

export const toggleRail = operation({
  label: "ui.toggleRail",
  depends: { flipRail, rail: railOpen.atScope.controller, host },
  run: async ({ flipRail, rail, host }) => {
    if (!host) return flipRail.run();

    const way = rail.get() ? "shut" : "open";
    const shift = host.document.startViewTransition(flipRail.run);
    shift.types.add("rail");
    shift.types.add(way);
    shift.ready.catch(() => undefined);
    await shift.updateCallbackDone;
    return rail.get();
  },
});

export const moveAccount = operation({
  label: "ui.moveAccount",
  input: z.object({ order: z.array(z.string()) }),
  depends: { kept: accountOrder.atScope.controller },
  run: ({ kept }, { input }) => {
    kept.set(input.order);
    return input.order;
  },
});

export const saveOrder = operation({
  label: "ui.saveOrder",
  depends: { kept: accountOrder.atScope.controller, memory, orderKey },
  run: ({ kept, memory, orderKey }) => {
    const order = kept.get();
    memory?.setItem(orderKey, JSON.stringify(order));
    return order;
  },
});

export const wide = data({ label: "ui.wide", initial: false });

const flipWide = operation({
  label: "ui.flipWide",
  depends: { wide: wide.atScope.controller, host },
  run: async ({ wide, host }) => {
    wide.set(!wide.get());
    await new Promise<void>((done) => (host ? host.setTimeout(done, 0) : done()));
    return wide.get();
  },
});

export const toggleWide = operation({
  label: "ui.toggleWide",
  depends: { flipWide, wide: wide.atScope.controller, host },
  run: async ({ flipWide, wide, host }) => {
    if (!host) return flipWide.run();

    const shift = host.document.startViewTransition(flipWide.run);
    shift.types.add("wide");
    shift.ready.catch(() => undefined);
    await shift.updateCallbackDone;
    return wide.get();
  },
});

export const ui = capsule({
  label: "ui",
  config: { memory, railKey, shutKey, orderKey, groupKey, stackKey, layoutKey, window: host },
  exports: {
    railOpen,
    toggleRail,
    shutAccounts,
    toggleAccount,
    foldersEdited,
    editFolders,
    accountOrder,
    moveAccount,
    saveOrder,
    grouping,
    setGrouping,
    look,
    tryLook,
    stacked,
    setStacked,
    layout,
    saveLayout,
    paletteOpen,
    openPalette,
    leave,
    wide,
    toggleWide,
  },
  hooks: {
    async start({ config, next, load }) {
      await next();
      const kept = z
        .enum(["open", "closed"])
        .catch("open")
        .parse(config.memory?.getItem(config.railKey));
      load(railOpen, { role: "state", explain: "The sidebar, open or closed" }).set(
        kept === "open",
      );

      const shut = idList.parse(config.memory?.getItem(config.shutKey));
      load(shutAccounts, { role: "state", explain: "The accounts folded in the sidebar" }).set(
        shut,
      );

      const order = idList.parse(config.memory?.getItem(config.orderKey));
      load(accountOrder, { role: "state", explain: "The order of accounts in the sidebar" }).set(
        order,
      );

      const by = groupShape.catch("day").parse(config.memory?.getItem(config.groupKey));
      load(grouping, { role: "state", explain: "How the mail list is grouped by date" }).set(by);

      load(stacked, { role: "state", explain: "Whether a conversation shows as one row" }).set(
        config.memory?.getItem(config.stackKey) !== "off",
      );

      const sizes = jsonOf.pipe(layoutShape).safeParse(config.memory?.getItem(config.layoutKey));
      if (sizes.success) {
        load(layout, { role: "state", explain: "The pane widths" }).set(sizes.data);
      }
    },
  },
});
