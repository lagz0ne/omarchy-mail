import { data, operation, resource, tag } from "@tinkered/core";
import { z } from "zod";

import { type FolderRow, mailBoard, type Row } from "@/mail/contract";
import { hidePeek } from "@/mail/peek";
import { accountOrder, grouping, stacked } from "@/ui";
import { dates } from "@/ui/dates";
import { groups } from "@/ui/group";

import type { IconName } from "./parts";

export const folderNames: Record<FolderRow["kind"], string> = {
  inbox: "Inbox",
  starred: "Starred",
  important: "Important",
  sent: "Sent",
  drafts: "Drafts",
  spam: "Spam",
  trash: "Trash",
  archive: "Archive",
  label: "",
};

export const folderIcons: Record<FolderRow["kind"], IconName> = {
  inbox: "Inbox",
  starred: "Star",
  important: "Flag",
  sent: "Send",
  drafts: "Draft",
  spam: "Spam",
  trash: "Trash",
  archive: "Archive",
  label: "Tag",
};

export const accounts = resource({
  label: "native.accounts",
  config: {},
  depends: () => ({ list: mailBoard.accounts.where({}), order: accountOrder }),
  factory: ({ list, order }) => {
    return list.get().toSorted((a, b) => (order.indexOf(a.id) >>> 0) - (order.indexOf(b.id) >>> 0));
  },
});

export type BoxRow = FolderRow & {
  readonly box: string;
  readonly title: string;
  readonly icon: IconName;
};

export const boxes = resource({
  label: "native.boxes",
  config: {},
  depends: () => ({ folders: mailBoard.folders.where({}) }),
  factory: ({ folders }) =>
    folders.get().map((f): BoxRow => ({
      ...f,
      box: f.id === "INBOX" ? f.account : `${f.account}~${f.id}`,
      title: folderNames[f.kind] || f.name,
      icon: folderIcons[f.kind],
    })),
});

const box = tag<string>({ label: "native.box" });

const searchIn = operation({
  label: "native.searchIn",
  input: z.string(),
  run: (_, { input }) => {
    const search = input.startsWith("search:") ? input.slice(7) : "";
    return { search, asked: search.trim().replace(/\s+/g, " ").toLowerCase() };
  },
});

export const heading = resource({
  label: "native.heading",
  config: { box: box.required },
  depends: () => ({ accounts: mailBoard.accounts.where({}), boxes: boxes({}), searchIn }),
  factory: ({ accounts, boxes, searchIn }, { config }) => {
    const [accountId = "", folderId = "INBOX"] = config.box.split("~");
    const own = accounts.get().find((a) => a.id === accountId);
    const all = boxes.get();
    const mine = all.filter((f) => f.account === accountId && f.id === folderId);
    const counted = own ? mine : all.filter((f) => f.kind === "inbox");
    const unread = counted.reduce((sum, f) => sum + f.unread, 0);
    const special = mine.find((f) => f.kind !== "inbox");
    const { name, email } = own ?? { name: "Inbox", email: "All inboxes" };

    return {
      title: special?.title ?? name,
      above: `${email} · ${unread.toLocaleString()} unread`,
      ...searchIn.run({ input: config.box }),
    };
  },
});

const none: readonly Row[] = [];

export const rows = resource({
  label: "native.rows",
  config: { box: box.required },
  depends: (c) => ({
    list: mailBoard.messages.where({ box: c.box }, { order: "-date" }),
    dates: dates({}),
    groups: groups({}),
    grouping,
    stacked,
  }),
  factory: ({ list, dates, groups, grouping, stacked }, { config }) => {
    const all = list.get();
    const formats = dates.get();
    const { arrange, gather } = groups.get();
    const levels = config.box.startsWith("search:") ? [] : grouping;
    const threads = Map.groupBy(all, (m) => `${m.account}|${m.thread}`);
    const flat = stacked ? [...threads.values()].flatMap((t) => t.slice(0, 1)) : all;
    const items = arrange(
      flat,
      levels.map((level) => (m: Row) => {
        const sender = level === "sender";
        const label = sender ? m.fromName || m.fromAddr : formats.group(m.date, level);
        return { key: sender ? m.fromAddr.toLowerCase() : label, label };
      }),
    );
    const under = gather(items, (m) =>
      stacked ? (threads.get(`${m.account}|${m.thread}`) ?? none) : [m],
    );

    return {
      count: all.length,
      items: items.map((item) =>
        item.kind === "head"
          ? { ...item, rows: under.get(item.key) ?? none }
          : {
              ...item,
              more: stacked
                ? (threads.get(`${item.row.account}|${item.row.thread}`) ?? none)
                : none,
            },
      ),
    };
  },
});

export const top = data({ label: "native.top", initial: { box: "", at: 0 } });

export const pinned = resource({
  label: "native.pinned",
  config: { box: box.required },
  depends: (c) => ({ list: rows({ box: c.box }), top }),
  factory: ({ list, top }, { config }) => {
    const at = top.box === config.box ? top.at : 0;
    const { items } = list.get();
    const head = items.slice(0, at + 1).findLast((item) => item.kind === "head");
    return head?.kind === "head" && items[at] !== head ? head : null;
  },
});

export const lines = data<readonly string[]>({ label: "native.lines", initial: [] });

type Bounds = {
  readonly x?: number;
  readonly y: number;
  readonly width?: number;
  readonly height: number;
};

type Native = { readonly id: number };

export type Seer = {
  readonly getElementBounds: (id: number) => Bounds | null;
  readonly getListScrollTop: (id: number) => readonly number[] | null;
  readonly scrollToItem: (id: number, at: number) => void;
};

export const seer = data<Seer | null>({ label: "native.seer", initial: null });

export const seats = resource({
  label: "native.seats",
  factory: () => {
    const seats: {
      pane: Native | null;
      list: Native | null;
      rows: Map<string, Native>;
      accounts: Map<string, Native>;
    } = { pane: null, list: null, rows: new Map(), accounts: new Map() };
    return seats;
  },
});

export const seeTop = operation({
  label: "native.seeTop",
  input: z.object({ box: z.string() }),
  depends: { top: top.atScope.controller, seer: seer.atScope.controller, seats, hidePeek },
  run: ({ top, seer, seats, hidePeek }, { input: { box } }) => {
    const list = seats.list?.id;
    if (list === undefined) return "absent" as const;

    const [at = 0] = seer.get()?.getListScrollTop(list) ?? [];
    if (top.get().box === box && top.get().at === at) return "same" as const;

    hidePeek.run();
    top.set({ box, at });
    return "moved" as const;
  },
});

const rowGuess = tag<number>({ label: "native.rowGuess", default: 74 });

const paneGuess = tag<number>({ label: "native.paneGuess", default: 600 });

const bounds = z.object({ y: z.number(), height: z.number() }).nullable();

export const sideOf = operation({
  label: "native.sideOf",
  input: z.object({ row: bounds, pane: bounds }),
  run: (_, { input: { row, pane } }) => {
    if (!row || !pane) return "unseen" as const;
    if (row.y < pane.y) return "above" as const;

    const past = row.y + row.height > pane.y + pane.height;
    return past ? ("below" as const) : ("seen" as const);
  },
});

export const landOn = operation({
  label: "native.landOn",
  input: z.object({
    at: z.number().int(),
    top: z.number(),
    side: z.enum(["unseen", "above", "below"]),
    height: z.number(),
  }),
  depends: { rowGuess },
  run: ({ rowGuess }, { input }) => {
    const { at, top, side, height } = input;
    const fits = Math.max(1, Math.floor(height / rowGuess) - 1);
    const down = side === "below" || (side === "unseen" && at > top);
    return Math.max(0, down ? at - fits + 1 : at - 1);
  },
});

export const boundsOf = operation({
  label: "native.boundsOf",
  input: z.object({ id: z.number().optional() }),
  depends: { seer: seer.atScope.controller },
  run: ({ seer }, { input: { id } }) =>
    id === undefined ? null : (seer.get()?.getElementBounds(id) ?? null),
});

const scrollTo = operation({
  label: "native.scrollTo",
  input: z.object({ at: z.number().int(), list: z.number(), pane: bounds, row: bounds }),
  depends: { seer: seer.atScope.controller, paneGuess, sideOf, landOn },
  run: ({ seer, paneGuess, sideOf, landOn }, { input }) => {
    const { at, list, pane, row } = input;
    const side = sideOf.run({ input: { row, pane } });
    if (side === "seen") return side;

    const { height } = pane ?? { height: paneGuess };
    const see = seer.get();
    const [top = 0] = see?.getListScrollTop(list) ?? [];
    see?.scrollToItem(list, landOn.run({ input: { at, top, side, height } }));
    return "moved" as const;
  },
});

export const follow = operation({
  label: "native.follow",
  input: z.object({ id: z.string() }),
  depends: { lines: lines.atScope.controller, seats, boundsOf, scrollTo },
  run: ({ lines, seats, boundsOf, scrollTo }, { input }) => {
    const at = lines.get().indexOf(input.id);
    const list = seats.list?.id;
    if (list === undefined || at < 0) return "absent" as const;

    const row = boundsOf.run({ input: { id: seats.rows.get(input.id)?.id } });
    const pane = boundsOf.run({ input: { id: seats.pane?.id } });
    return scrollTo.run({ input: { at, list, pane, row } });
  },
});
