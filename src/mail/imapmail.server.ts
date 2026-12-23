import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailAction } from "./contract";
import { imapClient } from "./imap.server";
import { checkShape } from "./net.server";
import { addressesOf, type Folder, type Meta } from "./store.server";
import { throttle } from "./throttle.server";

export const imapProvider = z.enum(["microsoft", "gmail"]);

export const imapHosts = tag<Readonly<Record<z.infer<typeof imapProvider>, string>>>({
  label: "imap.hosts",
  default: { microsoft: "outlook.office365.com", gmail: "imap.gmail.com" },
});

const newest = tag<number>({ label: "imap.newest", default: 150 });

const account = z.object({ provider: imapProvider, access: z.string(), user: z.string() });

const imapFolders = z.array(
  z.pipe(
    z.object({
      path: z.string(),
      name: z._default(z.string(), ""),
      specialUse: z.optional(z.string()),
      flags: z._default(z.instanceof(Set), new Set()),
    }),
    z.transform((f) => ({
      path: f.path,
      name: f.name || f.path,
      use: f.specialUse ?? "",
      selectable: !f.flags.has("\\Noselect"),
    })),
  ),
);

const fetchedSources = z.array(
  z.pipe(
    z.object({ uid: z.number(), source: z.optional(z.instanceof(Uint8Array)) }),
    z.transform((m) => ({ uid: String(m.uid), mime: m.source ? new Uint8Array(m.source) : null })),
  ),
);

const fetched = z.object({
  uid: z.number(),
  envelope: z._default(
    z.object({
      messageId: z._default(z.string(), ""),
      subject: z._default(z.string(), ""),
      date: z.optional(z.coerce.date()),
      from: z.pipe(
        z._default(
          z.array(
            z.object({ name: z._default(z.string(), ""), address: z._default(z.string(), "") }),
          ),
          [],
        ),
        z.transform((list) => list[0] ?? { name: "", address: "" }),
      ),
      to: z._default(z.array(z.object({ address: z._default(z.string(), "") })), []),
      cc: z._default(z.array(z.object({ address: z._default(z.string(), "") })), []),
    }),
    { messageId: "", subject: "", from: { name: "", address: "" }, to: [], cc: [] },
  ),
  flags: z._default(z.instanceof(Set), new Set()),
  bodyStructure: z.optional(z.object({ type: z.string() })),
});

const loginOf = operation({
  label: "imap.login",
  input: account,
  depends: { hosts: imapHosts },
  run: ({ hosts }, { input }) => ({
    host: hosts[input.provider],
    user: input.user,
    access: input.access,
  }),
});

const specialUses = tag<Readonly<Record<string, Folder["kind"]>>>({
  label: "imap.specialUses",
  default: {
    "\\Inbox": "inbox",
    "\\Flagged": "starred",
    "\\Sent": "sent",
    "\\Drafts": "drafts",
    "\\Junk": "spam",
    "\\Trash": "trash",
    "\\Archive": "archive",
    "\\All": "archive",
  },
});

export const placeOf = operation({
  label: "imap.place",
  input: z.string(),
  run: (_, { input }) => {
    const at = input.lastIndexOf("/");
    return { box: input.slice(0, at), uid: input.slice(at + 1) };
  },
});

export const imapFolderList = operation({
  label: "imap.folders",
  input: account,
  depends: { imap: imapClient, loginOf, throttle, specialUses, checkShape },
  run: async ({ imap, loginOf, throttle, specialUses, checkShape }, { input }) => {
    const login = loginOf.run({ input });
    const raw = await throttle.run(input.provider, (signal) => imap.folders({ ...login, signal }));
    const found = imapFolders.parse(
      await checkShape.run({ input: { source: "imap.folders", value: raw, shape: imapFolders } }),
    );

    const order = ["inbox", "starred", "sent", "drafts", "archive", "spam", "trash", "label"];
    const folders: Folder[] = found
      .filter((f) => f.selectable)
      .map((f) => ({
        id: f.path.toUpperCase() === "INBOX" ? "INBOX" : f.path,
        name: f.path.toUpperCase() === "INBOX" ? "Inbox" : f.name,
        kind:
          f.path.toUpperCase() === "INBOX" ? ("inbox" as const) : (specialUses[f.use] ?? "label"),
      }));
    return folders.sort(
      (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name),
    );
  },
});

const imapStatus = z.object({
  messages: z._default(z.number(), 0),
  unseen: z._default(z.number(), 0),
});

export const imapCounts = operation({
  label: "imap.counts",
  input: z.extend(account, { ids: z.array(z.string()) }),
  depends: { imap: imapClient, loginOf, throttle, checkShape },
  run: async ({ imap, loginOf, throttle, checkShape }, { input }) => {
    const login = loginOf.run({ input });
    const counts = [];
    for (const id of input.ids) {
      const raw = await throttle.run(input.provider, (signal) =>
        imap.status({ ...login, box: id, signal }),
      );
      const got = imapStatus.parse(
        await checkShape.run({ input: { source: "imap.status", value: raw, shape: imapStatus } }),
      );
      counts.push({ id, unread: got.unseen, total: got.messages });
    }
    return counts;
  },
});

const metasOf = operation({
  label: "imap.metas",
  input: z.object({ folder: z.string(), source: z.string(), rows: z.array(z.unknown()) }),
  depends: { checkShape, addressesOf },
  run: async ({ checkShape, addressesOf }, { input }): Promise<Meta[]> => {
    const listed = z.array(fetched);
    const found = listed.parse(
      await checkShape.run({ input: { source: input.source, value: input.rows, shape: listed } }),
    );
    return found.map((m) => ({
      pid: `${input.folder}/${m.uid}`,
      thread: `subj:${m.envelope.subject
        .replace(/^(\s*(re|fw|fwd|aw|sv|tr)\s*(\[\d+\])?\s*:)+/i, "")
        .trim()
        .toLowerCase()}`,
      fromName: m.envelope.from.name || m.envelope.from.address,
      fromAddr: m.envelope.from.address,
      subject: m.envelope.subject,
      snippet: "",
      date: m.envelope.date?.getTime() ?? 0,
      unread: !m.flags.has("\\Seen"),
      starred: m.flags.has("\\Flagged"),
      attach: m.bodyStructure?.type === "multipart/mixed",
      rcpt: addressesOf.run({
        input: [...m.envelope.to, ...m.envelope.cc].map((p) => p.address),
      }),
    }));
  },
});

export const imapPull = operation({
  label: "imap.pull",
  input: z.extend(account, { folder: z.string() }),
  depends: { imap: imapClient, loginOf, throttle, newest, metasOf },
  run: async ({ imap, loginOf, throttle, newest, metasOf }, { input }) => {
    const login = loginOf.run({ input });
    const box = await throttle.run(input.provider, (signal) =>
      imap.list({ ...login, box: input.folder, limit: newest, signal }),
    );
    const rows = await metasOf.run({
      input: { folder: input.folder, source: "imap.list", rows: box.rows },
    });
    const floor = box.rows.length >= newest ? Math.min(...rows.map((r) => r.date)) : 0;
    return { kind: "full" as const, rows, removed: [], cursor: box.validity, floor };
  },
});

export const imapOlder = operation({
  label: "imap.older",
  input: z.extend(account, { folder: z.string(), skip: z.number(), page: z.number() }),
  depends: { imap: imapClient, loginOf, throttle, metasOf },
  run: async ({ imap, loginOf, throttle, metasOf }, { input }) => {
    const login = loginOf.run({ input });
    const { folder, skip, page } = input;
    const box = await throttle.run(input.provider, (signal) =>
      imap.list({ ...login, box: folder, limit: page, skip, signal }),
    );
    const rows = await metasOf.run({ input: { folder, source: "imap.list", rows: box.rows } });
    return { rows, end: box.rows.length < page };
  },
});

const findIn = tag<Readonly<Record<z.infer<typeof imapProvider>, readonly Folder["kind"][]>>>({
  label: "imap.findIn",
  default: { gmail: ["archive"], microsoft: ["inbox", "archive", "sent"] },
});

const findLimit = tag<number>({ label: "imap.findLimit", default: 50 });

export const imapFind = operation({
  label: "imap.find",
  input: z.extend(account, { q: z.string(), places: z.record(z.string(), z.string()) }),
  depends: { imap: imapClient, loginOf, throttle, findIn, findLimit, metasOf },
  run: async (deps, { input }) => {
    const login = deps.loginOf.run({ input });
    const words = input.q.split(/\s+/).filter(Boolean);
    const query =
      input.provider === "gmail"
        ? { kind: "raw" as const, raw: input.q }
        : { kind: "words" as const, words };
    const boxes = [
      ...new Set(deps.findIn[input.provider].flatMap((kind) => input.places[kind] ?? [])),
    ];

    const found: Meta[] = [];
    for (const box of boxes) {
      const rows = await deps.throttle.run(input.provider, (signal) =>
        deps.imap.find({ ...login, box, query, limit: deps.findLimit, signal }),
      );
      found.push(
        ...(await deps.metasOf.run({ input: { folder: box, source: "imap.find", rows } })),
      );
    }
    return found.toSorted((a, b) => b.date - a.date).slice(0, deps.findLimit);
  },
});

export const imapRaw = operation({
  label: "imap.raw",
  input: z.extend(account, { pid: z.string() }),
  depends: { imap: imapClient, loginOf, throttle, placeOf, checkShape },
  run: async ({ imap, loginOf, throttle, placeOf, checkShape }, { input, raise }) => {
    const login = loginOf.run({ input });
    const { box, uid } = placeOf.run({ input: input.pid });
    const raw = await throttle.run(input.provider, (signal) =>
      imap.sources({ ...login, box, uids: [uid], signal }),
    );
    const [found] = fetchedSources.parse(
      await checkShape.run({ input: { source: "imap.source", value: raw, shape: fetchedSources } }),
    );
    const mime = found?.mime;
    if (!mime) return raise("ProviderFailed", { status: 404, url: `imap:${input.pid}`, body: "" });

    return mime;
  },
});

export const imapRaws = operation({
  label: "imap.raws",
  input: z.extend(account, { pids: z.array(z.string()) }),
  depends: { imap: imapClient, loginOf, throttle, placeOf, checkShape },
  run: async ({ imap, loginOf, throttle, placeOf, checkShape }, { input }) => {
    const login = loginOf.run({ input });
    const byBox = Map.groupBy(
      input.pids.map((pid) => placeOf.run({ input: pid })),
      (p) => p.box,
    );
    const found: { pid: string; mime: Uint8Array<ArrayBuffer> }[] = [];
    for (const [box, places] of byBox) {
      const uids = places.map((p) => p.uid);
      const raw = await throttle.run(input.provider, (signal) =>
        imap.sources({ ...login, box, uids, signal }),
      );
      const got = fetchedSources.parse(
        await checkShape.run({
          input: { source: "imap.sources", value: raw, shape: fetchedSources },
        }),
      );
      for (const m of got) if (m.mime) found.push({ pid: `${box}/${m.uid}`, mime: m.mime });
    }
    return found;
  },
});

const placesBy = operation({
  label: "imap.places",
  input: z.array(z.string()),
  depends: { placeOf },
  run: ({ placeOf }, { input }) => {
    const boxes = new Map<string, string[]>();
    for (const pid of input) {
      const { box, uid } = placeOf.run({ input: pid });
      boxes.set(box, [...(boxes.get(box) ?? []), uid]);
    }
    return [...boxes].map(([box, uids]) => ({ box, uids }));
  },
});

export const imapMark = operation({
  label: "imap.mark",
  input: z.extend(account, { pids: z.array(z.string()), unread: z.boolean() }),
  depends: { imap: imapClient, loginOf, throttle, placesBy },
  run: async ({ imap, loginOf, throttle, placesBy }, { input }) => {
    const login = loginOf.run({ input });
    for (const { box, uids } of placesBy.run({ input: input.pids })) {
      await throttle.run(input.provider, (signal) =>
        imap.flag({ ...login, box, uids, flag: "\\Seen", on: !input.unread, signal }),
      );
    }
  },
});

export const imapAct = operation({
  label: "imap.act",
  input: z.extend(account, {
    pids: z.array(z.string()),
    action: mailAction,
    to: z.optional(z.string()),
    places: z.record(z.string(), z.string()),
  }),
  depends: { imap: imapClient, loginOf, throttle, placesBy },
  run: async ({ imap, loginOf, throttle, placesBy }, { input }) => {
    const login = loginOf.run({ input });
    const groups = placesBy.run({ input: input.pids });
    if (input.action === "star" || input.action === "unstar") {
      const on = input.action === "star";
      for (const { box, uids } of groups) {
        await throttle.run(input.provider, (signal) =>
          imap.flag({ ...login, box, uids, flag: "\\Flagged", on, signal }),
        );
      }
      return "done" as const;
    }

    const to = input.action === "move" ? input.to : input.places[input.action];
    const moving = groups.filter((g) => g.box !== to);
    if (!to || moving.length === 0) return "unsupported" as const;

    for (const { box, uids } of moving) {
      await throttle.run(input.provider, (signal) =>
        imap.move({ ...login, box, uids, to, signal }),
      );
    }
    return "done" as const;
  },
});
