import { capsule, data, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

export type Memory = {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
};

const jsonOf = z.pipe(
  z.string(),
  z.transform((text, ctx): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      ctx.issues.push({ code: "custom", message: "not JSON", input: text });
      return z.NEVER;
    }
  }),
);

const memory = tag<Memory | null>({ label: "ui.memory", default: null });

const railKey = tag<string>({ label: "ui.railKey", default: "mail.rail" });

const shutKey = tag<string>({ label: "ui.shutKey", default: "mail.shut" });

const orderKey = tag<string>({ label: "ui.orderKey", default: "mail.order" });

const groupKey = tag<string>({ label: "ui.groupKey", default: "mail.group" });

export const groupLevels = ["day", "week", "month", "sender"] as const;

export const groupings = [...groupLevels, "off"] as const;

const levelShape = z.enum(groupLevels);

export type GroupLevel = z.infer<typeof levelShape>;

export type GroupChoice = (typeof groupings)[number];

export type Grouping = readonly GroupLevel[];

export const dateLevels: readonly GroupLevel[] = ["day", "week", "month"];

export const groupItems = ["date", "sender", "none"] as const;

export type GroupItem = (typeof groupItems)[number];

export const dateSteps = ["day", "week", "month"] as const;

export type DateStep = (typeof dateSteps)[number];

export const arrangementShape = z.object({
  order: z.array(z.enum(groupItems)).check(
    z.length(groupItems.length),
    z.refine((order) => new Set(order).size === order.length, "an item appears twice"),
  ),
  step: z.enum(dateSteps),
});

export type Arrangement = z.infer<typeof arrangementShape>;

export const levelsOf = z.pipe(
  arrangementShape,
  z.transform(({ order, step }): Grouping =>
    order
      .slice(0, order.indexOf("none"))
      .map((item): GroupLevel => (item === "date" ? step : "sender")),
  ),
);

const fromLevels = z.pipe(
  z.array(levelShape).check(
    z.refine((by) => new Set(by).size === by.length, "a level appears twice"),
    z.refine(
      (by) => by.filter((level) => dateLevels.includes(level)).length <= 1,
      "two date levels",
    ),
  ),
  z.transform((by): Arrangement => {
    const on = by.map((level): GroupItem => (level === "sender" ? "sender" : "date"));
    const off = groupItems.filter((item) => item !== "none" && !on.includes(item));
    const step = dateSteps.find((one) => by.includes(one)) ?? "day";
    return { order: [...on, "none", ...off], step };
  }),
);

const keptGrouping = z.union([
  z.pipe(jsonOf, arrangementShape),
  z.pipe(jsonOf, fromLevels),
  z.pipe(
    z.enum(groupings),
    z.transform((by) => fromLevels.parse(by === "off" ? [] : [by])),
  ),
]);

const firstArrangement: Arrangement = { order: ["date", "none", "sender"], step: "day" };

export const groupOrder = data<Arrangement>({
  label: "ui.groupOrder",
  initial: firstArrangement,
});

export const grouping = data<Grouping>({ label: "ui.grouping", initial: ["day"] });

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
    theme: z.optional(z.string()),
    font: z.optional(z.string()),
    group: z.optional(z.string()),
    stack: z.optional(z.string()),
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
  input: arrangementShape,
  depends: {
    kept: grouping.atScope.controller,
    order: groupOrder.atScope.controller,
    memory,
    groupKey,
  },
  run: ({ kept, order, memory, groupKey }, { input }) => {
    const by = levelsOf.parse(input);
    order.set(input);
    kept.set(by);
    memory?.setItem(groupKey, JSON.stringify(input));
    return by;
  },
});

export const moveGroup = operation({
  label: "ui.moveGroup",
  input: z.object({ item: z.enum(groupItems), to: z.int() }),
  depends: { order: groupOrder.atScope.controller, setGrouping },
  run: ({ order, setGrouping }, { input }) => {
    const now = order.get();
    const rest = now.order.filter((item) => item !== input.item);
    const to = Math.min(Math.max(input.to, 0), rest.length);
    const next = [...rest.slice(0, to), input.item, ...rest.slice(to)];
    if (next.join() === now.order.join()) return "same" as const;

    setGrouping.run({ input: { ...now, order: next } });
    return "moved" as const;
  },
});

export const flipGroup = operation({
  label: "ui.flipGroup",
  input: z.object({ item: z.enum(["date", "sender"]) }),
  depends: { order: groupOrder.atScope.controller, moveGroup },
  run: ({ order, moveGroup }, { input }) => {
    const now = order.get().order;
    const at = now.indexOf(input.item);
    const none = now.indexOf("none");
    moveGroup.run({ input: { item: input.item, to: none } });
    return at < none ? ("off" as const) : ("on" as const);
  },
});

export const setDateStep = operation({
  label: "ui.setDateStep",
  input: z.object({ step: z.enum(dateSteps) }),
  depends: { order: groupOrder.atScope.controller, setGrouping },
  run: ({ order, setGrouping }, { input }) =>
    setGrouping.run({ input: { ...order.get(), step: input.step } }),
});

export const groupDrag = data<GroupItem | "">({ label: "ui.groupDrag", initial: "" });

export const holdGroup = operation({
  label: "ui.holdGroup",
  input: z.object({ item: z.enum([...groupItems, ""]) }),
  depends: { held: groupDrag.atScope.controller },
  run: ({ held }, { input }) => {
    held.set(input.item);
    return input.item;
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

export const armed = data<string>({ label: "ui.armed", initial: "" });

export const arm = operation({
  label: "ui.arm",
  input: z.object({ key: z.string() }),
  depends: { armed: armed.atScope.controller },
  run: ({ armed }, { input }) => {
    armed.set(input.key);
    return input.key;
  },
});

export const draftPhases = ["closed", "editing", "sending", "failed"] as const;

export const draftModes = ["reply", "all", "forward", "new"] as const;

const draftShape = z.object({
  phase: z.enum(draftPhases),
  key: z.string(),
  mode: z.enum(draftModes),
  account: z.string(),
  reply: z.string(),
  to: z.string(),
  cc: z.string(),
  subject: z.string(),
  html: z.string(),
  text: z.string(),
  quote: z.boolean(),
  error: z.string(),
});

export type Draft = z.infer<typeof draftShape>;

export const closedDraft: Draft = {
  phase: "closed",
  key: "",
  mode: "new",
  account: "",
  reply: "",
  to: "",
  cc: "",
  subject: "",
  html: "",
  text: "",
  quote: true,
  error: "",
};

export const draft = data<Draft>({ label: "ui.draft", initial: closedDraft });

const newKey = tag<() => string>({ label: "ui.newKey", default: () => crypto.randomUUID() });

const prefixes = tag<Readonly<Record<Draft["mode"], { add: string; has: RegExp }>>>({
  label: "ui.subjectPrefixes",
  default: {
    reply: { add: "Re: ", has: /^re:/i },
    all: { add: "Re: ", has: /^re:/i },
    forward: { add: "Fwd: ", has: /^fwd?:/i },
    new: { add: "", has: /^/ },
  },
});

export const startDraft = operation({
  label: "ui.startDraft",
  input: z.pick(draftShape, {
    mode: true,
    account: true,
    reply: true,
    to: true,
    cc: true,
    subject: true,
  }),
  depends: { kept: draft.atScope.controller, newKey, prefixes },
  run: ({ kept, newKey, prefixes }, { input }) => {
    const was = kept.get();
    const same = was.reply === input.reply && was.mode === input.mode;
    if (was.phase === "sending" || (was.phase !== "closed" && same)) return was;

    const prefix = prefixes[input.mode];
    const subject = prefix.has.test(input.subject) ? input.subject : prefix.add + input.subject;
    const carry = was.phase !== "closed" && was.reply === input.reply;
    const body = carry ? { html: was.html, text: was.text } : { html: "", text: "" };
    const next = {
      ...closedDraft,
      ...input,
      ...body,
      phase: "editing" as const,
      key: newKey(),
      subject,
    };
    kept.set(next);
    return next;
  },
});

export const editDraft = operation({
  label: "ui.editDraft",
  input: z.partial(
    z.pick(draftShape, {
      account: true,
      to: true,
      cc: true,
      subject: true,
      html: true,
      text: true,
      quote: true,
    }),
  ),
  depends: { kept: draft.atScope.controller },
  run: ({ kept }, { input }) => {
    const was = kept.get();
    if (was.phase !== "editing" && was.phase !== "failed") return was;

    const next = { ...was, ...input, phase: "editing" as const, error: "" };
    kept.set(next);
    return next;
  },
});

export const closeDraft = operation({
  label: "ui.closeDraft",
  depends: { kept: draft.atScope.controller },
  run: ({ kept }) => {
    const was = kept.get();
    if (was.phase === "sending") return was;

    kept.set(closedDraft);
    return closedDraft;
  },
});

export const beginSend = operation({
  label: "ui.beginSend",
  depends: { kept: draft.atScope.controller },
  run: ({ kept }) => {
    const was = kept.get();
    if (was.phase !== "editing" && was.phase !== "failed") return null;

    const next = { ...was, phase: "sending" as const, error: "" };
    kept.set(next);
    return next;
  },
});

export const endSend = operation({
  label: "ui.endSend",
  input: z.object({ key: z.string(), error: z.string() }),
  depends: { kept: draft.atScope.controller },
  run: ({ kept }, { input }) => {
    const was = kept.get();
    if (was.phase !== "sending" || was.key !== input.key) return was;

    const next = input.error
      ? { ...was, phase: "failed" as const, error: input.error }
      : closedDraft;
    kept.set(next);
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

const idList = z.catch(z.pipe(jsonOf, z.array(z.string())), []);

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
    armed,
    arm,
    draft,
    startDraft,
    editDraft,
    closeDraft,
    beginSend,
    endSend,
    accountOrder,
    moveAccount,
    saveOrder,
    grouping,
    groupOrder,
    setGrouping,
    moveGroup,
    flipGroup,
    setDateStep,
    groupDrag,
    holdGroup,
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
        .catch(z.enum(["open", "closed"]), "open")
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

      const arranged = z
        .catch(keptGrouping, firstArrangement)
        .parse(config.memory?.getItem(config.groupKey));
      load(groupOrder, { role: "state", explain: "The grouping rows, in their order" }).set(
        arranged,
      );
      load(grouping, { role: "state", explain: "How the mail list is grouped" }).set(
        levelsOf.parse(arranged),
      );

      load(stacked, { role: "state", explain: "Whether a conversation shows as one row" }).set(
        config.memory?.getItem(config.stackKey) !== "off",
      );

      const sizes = z.pipe(jsonOf, layoutShape).safeParse(config.memory?.getItem(config.layoutKey));
      if (sizes.success) {
        load(layout, { role: "state", explain: "The pane widths" }).set(sizes.data);
      }
    },
  },
});
