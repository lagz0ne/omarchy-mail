import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { accessToken } from "./auth.server";
import { calendarBy, keepEvents, loadCalendarStates, noteCalendar } from "./calendar.server";
import { mailAction, mailBoard, provider, syncing } from "./contract";
import { embedder } from "./embed.server";
import {
  googleFolderPull,
  googleOlder,
  googleFind,
  googleFolders,
  googleMark,
  googlePull,
  googleAct,
  googleCounts,
  googleRaw,
  googleRaws,
} from "./google.server";
import {
  imapAct,
  imapCounts,
  imapFind,
  imapFolderList,
  imapMark,
  imapOlder,
  imapPull,
  imapRaw,
  imapRaws,
} from "./imapmail.server";
import { announce } from "./notify.server";
import type { Pulled } from "./provider.server";
import { textOf } from "./render.server";
import { keepSource } from "./source.server";
import {
  meta,
  applySync,
  boxOf,
  depthOf,
  markOlder,
  placesIn,
  setDepth,
  flagMessage,
  keepChunks,
  keepHits,
  listAccounts,
  loadFolders,
  loadSearches,
  missingSources,
  noteSearch,
  noteSync,
  pendingChunks,
  placesOf,
  saveVectors,
  unchunked,
  searchKey,
  saveCounts,
  saveFolders,
  touchBox,
  watchedBoxes,
} from "./store.server";
import { type Job, throttle } from "./throttle.server";

const pullBy = operation({
  label: "sync.pullBy",
  input: z.object({
    provider,
    access: z.string(),
    user: z.string(),
    cursor: z.nullable(z.string()),
  }),
  depends: { googlePull, imapPull },
  run: async ({ googlePull, imapPull }, { input }): Promise<Pulled> => {
    const { provider, access, user } = input;
    if (provider === "google") return googlePull.run({ input: { access, cursor: input.cursor } });

    return imapPull.run({ input: { provider, access, user, folder: "INBOX" } });
  },
});

export const rawBy = operation({
  label: "sync.rawBy",
  input: z.object({ provider, access: z.string(), user: z.string(), pid: z.string() }),
  depends: { googleRaw, imapRaw },
  run: async ({ googleRaw, imapRaw }, { input }) => {
    const { provider, access, user, pid } = input;
    if (provider === "google") return googleRaw.run({ input: { access, pid } });

    return imapRaw.run({ input: { provider, access, user, pid } });
  },
});

export const markBy = operation({
  label: "sync.markBy",
  input: z.object({
    provider,
    access: z.string(),
    user: z.string(),
    pids: z.array(z.string()),
    unread: z.boolean(),
  }),
  depends: { googleMark, imapMark },
  run: async ({ googleMark, imapMark }, { input }) => {
    const { provider, access, user, pids, unread } = input;
    if (provider === "google") await googleMark.run({ input: { access, pids, unread } });
    else await imapMark.run({ input: { provider, access, user, pids, unread } });
  },
});

export const actBy = operation({
  label: "sync.actBy",
  input: z.object({
    provider,
    access: z.string(),
    user: z.string(),
    pids: z.array(z.string()),
    action: mailAction,
    from: z.string(),
    to: z.optional(z.string()),
    places: z.record(z.string(), z.string()),
  }),
  depends: { googleAct, imapAct },
  run: async ({ googleAct, imapAct }, { input }) => {
    const { provider } = input;
    if (provider === "google") return googleAct.run({ input });

    return imapAct.run({ input: { ...input, provider } });
  },
});

const keepPull = operation({
  label: "sync.keep",
  input: z.object({ account: z.string(), pulled: z.custom<Pulled>() }),
  depends: { applySync },
  run: ({ applySync }, { input }) => {
    const { account, pulled } = input;
    switch (pulled.kind) {
      case "full":
        return {
          cursor: pulled.cursor,
          fresh: applySync.run({
            input: {
              account,
              folder: "INBOX",
              full: true,
              floor: pulled.floor,
              rows: pulled.rows,
              removed: [],
            },
          }).fresh,
        };
      case "delta":
        return {
          cursor: pulled.cursor,
          fresh: applySync.run({
            input: {
              account,
              folder: "INBOX",
              full: false,
              rows: pulled.rows,
              removed: pulled.removed,
            },
          }).fresh,
        };
      case "reset":
        return { cursor: null, fresh: [] };
    }
  },
});

const foldersBy = operation({
  label: "sync.foldersBy",
  input: z.object({ provider, access: z.string(), user: z.string() }),
  depends: { googleFolders, imapFolderList },
  run: async ({ googleFolders, imapFolderList }, { input }) => {
    const { provider, access, user } = input;
    if (provider === "google") return googleFolders.run({ input: { access } });

    return imapFolderList.run({ input: { provider, access, user } });
  },
});

const countsBy = operation({
  label: "sync.countsBy",
  input: z.object({ provider, access: z.string(), user: z.string(), ids: z.array(z.string()) }),
  depends: { googleCounts, imapCounts },
  run: async ({ googleCounts, imapCounts }, { input }) => {
    const { provider, access, user, ids } = input;
    if (provider === "google") return googleCounts.run({ input: { access, ids } });

    return imapCounts.run({ input: { provider, access, user, ids } });
  },
});

export const countFolders = operation({
  label: "sync.counts",
  input: z.object({ account: z.string(), provider, access: z.string(), user: z.string() }),
  depends: { loadFolders, countsBy, saveCounts },
  run: async ({ loadFolders, countsBy, saveCounts }, { input }) => {
    const ids = loadFolders
      .run({ input: { account: input.account } })
      .filter((f) => f.shown)
      .map((f) => f.id);
    const { provider, access, user } = input;

    const counts = await countsBy.run({ input: { provider, access, user, ids } });
    saveCounts.run({ input: { account: input.account, counts } });
    return counts.length;
  },
});

const folderPullBy = operation({
  label: "sync.folderPullBy",
  input: z.object({ provider, access: z.string(), user: z.string(), folder: z.string() }),
  depends: { googleFolderPull, imapPull },
  run: async ({ googleFolderPull, imapPull }, { input }) => {
    const { provider, access, user, folder } = input;
    if (provider === "google") return googleFolderPull.run({ input: { access, folder } });

    const pulled = await imapPull.run({ input: { provider, access, user, folder } });
    return { rows: pulled.rows, floor: pulled.floor };
  },
});

const olderBy = operation({
  label: "sync.olderBy",
  input: z.object({
    provider,
    access: z.string(),
    user: z.string(),
    folder: z.string(),
    before: z.number(),
    skip: z.number(),
    page: z.number(),
  }),
  depends: { googleOlder, imapOlder },
  run: async ({ googleOlder, imapOlder }, { input }) => {
    const { provider, access, user, folder, before, skip, page } = input;
    if (provider === "google") {
      return googleOlder.run({ input: { access, folder, before, page } });
    }
    return imapOlder.run({ input: { provider, access, user, folder, skip, page } });
  },
});

export const syncAccount = operation({
  label: "sync.account",
  input: z.object({ id: z.string(), provider, user: z.string(), cursor: z.nullable(z.string()) }),
  depends: { accessToken, pullBy, keepPull, foldersBy, saveFolders },
  run: async ({ accessToken, pullBy, keepPull, foldersBy, saveFolders }, { input }) => {
    const access = await accessToken.run({
      input: { account: input.id, provider: input.provider },
    });
    const { provider, user } = input;
    let pulled = await pullBy.run({ input: { provider, access, user, cursor: input.cursor } });

    if (pulled.kind === "reset") {
      pulled = await pullBy.run({ input: { provider, access, user, cursor: null } });
    }
    const folders = await foldersBy.run({ input: { provider, access, user } });
    saveFolders.run({ input: { account: input.id, folders } });
    return keepPull.run({ input: { account: input.id, pulled } });
  },
});

export const syncBox = operation({
  label: "sync.box",
  input: z.object({ account: z.string(), folder: z.string() }),
  depends: { listAccounts, accessToken, folderPullBy, applySync, touchBox },
  run: async (
    { listAccounts, accessToken, folderPullBy, applySync, touchBox },
    { input, clock },
  ) => {
    const owner = listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return 0;

    const { provider, email: user } = owner;
    const access = await accessToken.run({ input: { account: owner.id, provider } });
    const { rows, floor } = await folderPullBy.run({
      input: { provider, access, user, folder: input.folder },
    });
    applySync.run({ input: { ...input, full: true, floor, rows, removed: [] } });
    touchBox.run({ input: { ...input, at: clock.currentTimeMillis(), what: "synced" } });
    return rows.length;
  },
});

const findBy = operation({
  label: "sync.findBy",
  input: z.object({
    provider,
    access: z.string(),
    user: z.string(),
    q: z.string(),
    places: z.record(z.string(), z.string()),
  }),
  depends: { googleFind, imapFind },
  run: async ({ googleFind, imapFind }, { input }) => {
    const { provider, access, q } = input;
    if (provider === "google") return googleFind.run({ input: { access, q } });

    return imapFind.run({ input: { ...input, provider } });
  },
});

const findAt = operation({
  label: "sync.findAt",
  input: z.object({ account: z.string(), provider, user: z.string(), q: z.string() }),
  depends: { accessToken, placesOf, findBy },
  run: async (deps, { input }) => {
    const { account, provider, user, q } = input;
    const done = await deps.accessToken
      .run({ input: { account, provider } })
      .then((access) =>
        deps.findBy.settle({
          input: { provider, access, user, q, places: deps.placesOf.run({ input: { account } }) },
        }),
      )
      .catch(() => null);
    return done?.status === "success" ? done.value : null;
  },
});

export const findRemote = operation({
  label: "sync.find",
  input: z.object({ account: z.string(), q: z.string() }),
  depends: { listAccounts, findAt, keepHits, noteSearch, invalidate: mailBoard.invalidate },
  run: async (deps, { input, clock }) => {
    const owner = deps.listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return "gone";

    const { q } = input;
    const rows = await deps.findAt.run({
      input: { account: owner.id, provider: owner.provider, user: owner.email, q },
    });
    const at = clock.currentTimeMillis();
    const account = owner.id;
    if (rows) deps.keepHits.run({ input: { account, q, rows, at } });
    const state = rows ? ("done" as const) : ("failed" as const);
    deps.noteSearch.run({ input: { q, account, state, found: rows?.length ?? 0, at } });
    await deps.invalidate.run({ input: { messages: {}, searches: {} } });
    return state === "done" ? "" : "failed";
  },
});

const watchFor = tag<number>({ label: "sync.watchFor", default: 10 * 60_000 });

const fresh = tag<number>({ label: "sync.fresh", default: 60_000 });

const ahead = tag<number>({ label: "sync.ahead", default: 50 });

const rawsBy = operation({
  label: "sync.rawsBy",
  input: z.object({ provider, access: z.string(), user: z.string(), pids: z.array(z.string()) }),
  depends: { googleRaws, imapRaws },
  run: async ({ googleRaws, imapRaws }, { input }) => {
    const { provider, access, user, pids } = input;
    if (provider === "google") return googleRaws.run({ input: { access, pids } });

    return imapRaws.run({ input: { provider, access, user, pids } });
  },
});

const prefetchAccount = operation({
  label: "sync.prefetch.account",
  input: z.object({ id: z.string(), provider, user: z.string() }),
  depends: { missingSources, accessToken, rawsBy, keepSource, ahead },
  run: async ({ missingSources, accessToken, rawsBy, keepSource, ahead }, { input }) => {
    const pids = missingSources.run({ input: { account: input.id, limit: ahead } });
    if (pids.length === 0) return 0;

    const access = await accessToken.run({
      input: { account: input.id, provider: input.provider },
    });
    const got = await rawsBy.run({
      input: { provider: input.provider, access, user: input.user, pids },
    });
    for (const m of got) {
      await keepSource.run({ input: { account: input.id, pid: m.pid, mime: m.mime } });
    }
    return got.length;
  },
});

const priorities = tag<Readonly<Record<"view" | "inbox" | "quiet" | "ahead" | "later", number>>>({
  label: "sync.priorities",
  default: { view: 0, inbox: 1, quiet: 1.5, ahead: 2, later: 3 },
});

const queueIndex = operation({
  label: "sync.queueIndex",
  depends: { throttle, priorities },
  run: ({ throttle, priorities }) =>
    throttle.enqueue({
      key: "index",
      family: "local",
      priority: priorities.later,
      task: { kind: "index" },
    }),
});

const keepOnClose = tag<readonly string[]>({ label: "sync.keepOnClose", default: ["mark"] });

const mailTasks = [
  z.object({ kind: z.literal("inbox"), account: z.string() }),
  z.object({ kind: z.literal("box"), account: z.string(), folder: z.string() }),
  z.object({ kind: z.literal("ahead"), account: z.string() }),
  z.object({ kind: z.literal("counts"), account: z.string() }),
  z.object({ kind: z.literal("find"), account: z.string(), q: z.string() }),
  z.object({ kind: z.literal("older"), account: z.string(), folder: z.string() }),
  z.object({
    kind: z.literal("mark"),
    account: z.string(),
    pids: z.array(z.string()),
    unread: z.boolean(),
  }),
] as const;

const mailTask = z.discriminatedUnion("kind", mailTasks);

const task = z.discriminatedUnion("kind", [
  ...mailTasks,
  z.object({ kind: z.literal("calendar"), account: z.string() }),
]);

export const queueTask = operation({
  label: "sync.queue",
  input: z.object({ task, priority: z.enum(["view", "inbox", "quiet", "ahead", "later"]) }),
  depends: { listAccounts, throttle, priorities, keepOnClose },
  run: ({ listAccounts, throttle, priorities, keepOnClose }, { input }) => {
    const owner = listAccounts.run().find((a) => a.id === input.task.account);
    if (!owner) return "gone" as const;

    const where =
      input.task.kind === "box" || input.task.kind === "older"
        ? `:${input.task.folder}`
        : input.task.kind === "mark"
          ? `:${input.task.pids.join(",")}:${input.task.unread ? 1 : 0}`
          : input.task.kind === "find"
            ? `:${input.task.q}`
            : "";
    return throttle.enqueue({
      key: `${input.task.kind}:${owner.id}${where}`,
      family: owner.provider,
      priority: priorities[input.priority],
      task: input.task,
      keep: keepOnClose.includes(input.task.kind),
    });
  },
});

const findFresh = tag<number>({ label: "sync.findFresh", default: 5 * 60_000 });

export const findEverywhere = operation({
  label: "sync.findEverywhere",
  input: z.object({ q: z.string() }),
  depends: {
    listAccounts,
    loadSearches,
    noteSearch,
    searchKey,
    queueTask,
    findFresh,
    invalidate: mailBoard.invalidate,
  },
  run: async (deps, { input, clock }) => {
    const q = deps.searchKey.run({ input: input.q });
    if (!q) return 0;

    const now = clock.currentTimeMillis();
    const known = deps.loadSearches.run({ input: { q } });
    const stale = deps.listAccounts.run().filter((a) => {
      const last = known.find((s) => s.account === a.id);
      return !last || last.state === "failed" || now - last.at > deps.findFresh;
    });
    for (const a of stale) {
      deps.noteSearch.run({
        input: { q, account: a.id, state: "searching", found: 0, at: now },
      });
      deps.queueTask.run({
        input: { task: { kind: "find", account: a.id, q }, priority: "view" },
      });
    }
    if (stale.length) await deps.invalidate.run({ input: { searches: {} } });
    return stale.length;
  },
});

const outcomeOf = operation({
  label: "sync.outcome",
  input: z.object({ done: z.unknown(), first: z.boolean() }),
  run: (_, { input }) => {
    const done = z
      .object({
        status: z.literal("success"),
        value: z.object({ cursor: z.nullable(z.string()), fresh: z.array(meta) }),
      })
      .safeParse(input.done);
    if (done.success) {
      const fresh = input.first ? [] : done.data.value.fresh;
      return { error: "", cursor: done.data.value.cursor, fresh };
    }

    const failure = z
      .object({
        error: z.looseObject({
          kind: z.optional(z.string()),
          payload: z.optional(z.looseObject({ status: z.optional(z.number()) })),
        }),
      })
      .safeParse(input.done);
    const kind = failure.success ? (failure.data.error.kind ?? "failed") : "failed";
    const status = failure.success ? failure.data.error.payload?.status : undefined;
    return { error: status ? `${kind} ${status}` : kind, cursor: null, fresh: [] };
  },
});

const syncInbox = operation({
  label: "sync.inbox",
  input: z.object({ account: z.string() }),
  depends: {
    listAccounts,
    syncAccount,
    noteSync,
    queueTask,
    announce,
    outcomeOf,
    invalidate: mailBoard.invalidate,
  },
  run: async (deps, { input, clock }) => {
    const owner = deps.listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return "gone";

    const done = await deps.syncAccount.settle({
      input: { id: owner.id, provider: owner.provider, user: owner.email, cursor: owner.cursor },
    });
    const { error, cursor, fresh } = deps.outcomeOf.run({
      input: { done, first: owner.cursor === null },
    });
    deps.noteSync.run({ input: { id: owner.id, cursor, at: clock.currentTimeMillis(), error } });
    const same = !error && owner.provider === "google" && cursor === owner.cursor;
    if (same && fresh.length === 0) {
      await deps.invalidate.run({ input: { accounts: {} } });
      return "same";
    }

    if (fresh.length) {
      await deps.announce.run({ input: { account: owner.id, email: owner.email, rows: fresh } });
    }
    await deps.invalidate.run({ input: { accounts: {}, messages: {}, folders: {}, pages: {} } });
    if (!error) {
      deps.queueTask.run({
        input: { task: { kind: "ahead", account: owner.id }, priority: "ahead" },
      });
      deps.queueTask.run({
        input: { task: { kind: "counts", account: owner.id }, priority: "later" },
      });
    }
    return error;
  },
});

const fetchAhead = operation({
  label: "sync.ahead",
  input: z.object({ account: z.string() }),
  depends: { listAccounts, prefetchAccount, queueIndex, invalidate: mailBoard.invalidate },
  run: async ({ listAccounts, prefetchAccount, queueIndex, invalidate }, { input }) => {
    const owner = listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return 0;

    const fetched = await prefetchAccount.run({
      input: { id: owner.id, provider: owner.provider, user: owner.email },
    });
    if (fetched > 0) {
      queueIndex.run();
      await invalidate.run({ input: { messages: {} } });
    }
    return fetched;
  },
});

const countLater = operation({
  label: "sync.countLater",
  input: z.object({ account: z.string() }),
  depends: { listAccounts, accessToken, countFolders, invalidate: mailBoard.invalidate },
  run: async ({ listAccounts, accessToken, countFolders, invalidate }, { input }) => {
    const owner = listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return 0;

    const { provider, email: user } = owner;
    const access = await accessToken.run({ input: { account: owner.id, provider } });
    const counted = await countFolders.run({
      input: { account: owner.id, provider, access, user },
    });
    await invalidate.run({ input: { folders: {} } });
    return counted;
  },
});

export const markRemote = operation({
  label: "sync.markRemote",
  input: z.object({ account: z.string(), pids: z.array(z.string()), unread: z.boolean() }),
  depends: { listAccounts, accessToken, markBy, flagMessage, invalidate: mailBoard.invalidate },
  run: async (deps, { input }) => {
    const owner = deps.listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return "gone";

    const done = await deps.accessToken
      .run({ input: { account: owner.id, provider: owner.provider } })
      .then((access) =>
        deps.markBy.settle({
          input: { ...input, provider: owner.provider, access, user: owner.email },
        }),
      )
      .catch(() => null);
    if (done?.status === "success") return "";

    for (const pid of input.pids) {
      deps.flagMessage.run({ input: { account: input.account, pid, unread: !input.unread } });
    }
    await deps.invalidate.run({ input: { messages: {}, folders: {} } });
    return "failed";
  },
});

const indexBatch = tag<{ readonly fill: number; readonly embed: number }>({
  label: "sync.indexBatch",
  default: { fill: 40, embed: 16 },
});

export const indexLater = operation({
  label: "sync.index",
  depends: {
    unchunked,
    textOf,
    keepChunks,
    pendingChunks,
    embedder,
    saveVectors,
    indexBatch,
    queueIndex,
  },
  run: async (deps) => {
    for (const raw of deps.unchunked.run({ input: { limit: deps.indexBatch.fill } })) {
      const text = await deps.textOf.run({ input: { mime: raw.mime } });
      deps.keepChunks.run({ input: { account: raw.account, pid: raw.pid, text } });
    }

    const todo = deps.pendingChunks.run({ input: { limit: deps.indexBatch.embed } });
    if (!deps.embedder.on || todo.length === 0) return 0;

    const vecs = await deps.embedder.embed(
      todo.map((c) => `passage: ${c.subject} — ${c.from_name}\n${c.text}`),
    );
    const rows = todo.flatMap((c, i) => {
      const vec = vecs[i];
      return vec ? [{ account: c.account, pid: c.pid, seq: c.seq, vec }] : [];
    });
    deps.saveVectors.run({ input: { rows } });
    deps.queueIndex.run();
    return rows.length;
  },
});

const olderPage = tag<number>({ label: "sync.olderPage", default: 100 });

const pullOlder = operation({
  label: "sync.older.pull",
  input: z.object({ account: z.string(), folder: z.string() }),
  depends: { listAccounts, accessToken, olderBy, applySync, placesIn, olderPage },
  run: async (deps, { input, clock }) => {
    const owner = deps.listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return "gone" as const;

    const box = input.folder === "INBOX" ? owner.id : `${owner.id}~${input.folder}`;
    const place = deps.placesIn.run({ input: box }).find((p) => p.account === owner.id);
    const { provider, email: user } = owner;
    const access = await deps.accessToken.run({ input: { account: owner.id, provider } });
    const got = await deps.olderBy.run({
      input: {
        provider,
        access,
        user,
        folder: input.folder,
        before: place?.oldest || clock.currentTimeMillis(),
        skip: place?.count ?? 0,
        page: deps.olderPage,
      },
    });

    deps.applySync.run({ input: { ...input, full: false, rows: got.rows, removed: [] } });
    return got.end ? ("end" as const) : ("more" as const);
  },
});

export const fetchOlder = operation({
  label: "sync.older",
  input: z.object({ account: z.string(), folder: z.string() }),
  depends: { pullOlder, markOlder, invalidate: mailBoard.invalidate },
  run: async ({ pullOlder, markOlder, invalidate }, { input }) => {
    const done = await pullOlder.settle({ input });
    const out = done.status === "success" ? done.value : ("failed" as const);
    markOlder.run({ input: { ...input, state: out === "end" ? "end" : "" } });
    await invalidate.run({ input: { messages: {}, pages: {} } });
    return out;
  },
});

const pullCalendar = operation({
  label: "sync.calendar.pull",
  input: z.object({ account: z.string(), provider }),
  depends: { accessToken, calendarBy },
  run: async ({ accessToken, calendarBy }, { input }) => {
    const access = await accessToken.run({ input: { ...input, aim: "calendar" } });
    return calendarBy.run({ input: { provider: input.provider, access } });
  },
});

const refusedBy = tag<readonly number[]>({ label: "sync.refusedBy", default: [400, 401, 403] });

const turnedOff = tag<{ readonly says: RegExp; readonly text: string }>({
  label: "sync.calendar.turnedOff",
  default: {
    says: /accessNotConfigured|SERVICE_DISABLED|has not been used in project/,
    text: "The Calendar API is turned off in this app's Google Cloud project.",
  },
});

const calendarFailure = operation({
  label: "sync.calendar.failure",
  input: z.object({ error: z.unknown() }),
  depends: { refusedBy, turnedOff },
  run: ({ refusedBy, turnedOff }, { input }) => {
    const why = z
      .catch(
        z.object({
          kind: z.catch(z.string(), "failed"),
          payload: z.catch(z.partial(z.object({ status: z.number(), body: z.string() })), {}),
        }),
        { kind: "failed", payload: {} },
      )
      .parse(input.error);
    if (turnedOff.says.test(why.payload.body ?? "")) {
      return { state: "failed" as const, error: turnedOff.text };
    }

    const status = why.payload.status ?? 0;
    const refused = refusedBy.includes(status) || why.kind === "SignedOut";
    return {
      state: refused ? ("needs" as const) : ("failed" as const),
      error: status ? `${why.kind} ${status}` : why.kind,
    };
  },
});

const markCalendar = operation({
  label: "sync.calendar.mark",
  input: z.object({
    account: z.string(),
    state: z.enum(["ok", "needs", "failed", "off"]),
    error: z.string(),
    at: z.number(),
  }),
  depends: { noteCalendar, invalidate: mailBoard.invalidate },
  run: async ({ noteCalendar, invalidate }, { input }) => {
    noteCalendar.run({ input });
    await invalidate.run({ input: { events: {}, calendarStates: {} } });
    return input.state;
  },
});

export const syncCalendar = operation({
  label: "sync.calendar",
  input: z.object({ account: z.string() }),
  depends: { listAccounts, pullCalendar, keepEvents, markCalendar, calendarFailure },
  run: async (deps, { input, clock }) => {
    const owner = deps.listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return "gone" as const;

    const at = clock.currentTimeMillis();
    const mark = { account: owner.id, at, error: "" };
    if (owner.provider === "gmail") {
      return deps.markCalendar.run({ input: { ...mark, state: "off" } });
    }

    const done = await deps.pullCalendar.settle({
      input: { account: owner.id, provider: owner.provider },
    });
    if (done.status === "success") {
      deps.keepEvents.run({ input: { account: owner.id, events: done.value } });
      return deps.markCalendar.run({ input: { ...mark, state: "ok" } });
    }

    const failure = deps.calendarFailure.run({
      input: { error: done.status === "failed" ? done.error : {} },
    });
    return deps.markCalendar.run({ input: { ...mark, ...failure } });
  },
});

const runMailTask = operation({
  label: "sync.mailTask",
  input: mailTask,
  depends: {
    syncInbox,
    syncBox,
    fetchAhead,
    countLater,
    markRemote,
    findRemote,
    fetchOlder,
    invalidate: mailBoard.invalidate,
  },
  run: async (deps, { input: job }) => {
    switch (job.kind) {
      case "inbox":
        return await deps.syncInbox.run({ input: job });
      case "box":
        await deps.syncBox.run({ input: job });
        await deps.invalidate.run({ input: { messages: {} } });
        return "";
      case "ahead":
        return await deps.fetchAhead.run({ input: job });
      case "counts":
        return await deps.countLater.run({ input: job });
      case "mark":
        return await deps.markRemote.run({ input: job });
      case "find":
        return await deps.findRemote.run({ input: job });
      case "older":
        return await deps.fetchOlder.run({ input: job });
    }
  },
});

const runTask = operation({
  label: "sync.task",
  input: task,
  depends: { runMailTask, syncCalendar },
  run: async ({ runMailTask, syncCalendar }, { input: job }) => {
    if (job.kind === "calendar") return syncCalendar.run({ input: job });
    return runMailTask.run({ input: job });
  },
});

export const runJob = operation({
  label: "sync.job",
  input: z.custom<Job>(),
  depends: { runTask, indexLater, throttle, priorities, status: syncing.controller },
  run: async (deps, { input, clock }) => {
    if (input.family === "local") return deps.indexLater.run();

    const loud = input.priority !== deps.priorities.quiet;
    deps.status.set({ busy: loud || deps.status.get().busy, at: deps.status.get().at });
    try {
      return await deps.runTask.run({ input: task.parse(input.task) });
    } finally {
      deps.status.set({ busy: deps.throttle.size() > 1, at: clock.currentTimeMillis() });
    }
  },
});

const calendarEvery = tag<number>({ label: "sync.calendarEvery", default: 10 * 60_000 });

export const syncAll = operation({
  label: "sync.all",
  depends: {
    listAccounts,
    watchedBoxes,
    queueTask,
    watchFor,
    queueIndex,
    loadCalendarStates,
    calendarEvery,
  },
  run: (deps, { clock }) => {
    const { listAccounts, watchedBoxes, queueTask, watchFor, queueIndex } = deps;
    queueIndex.run();

    const now = clock.currentTimeMillis();
    const calendars = deps.loadCalendarStates.run({ input: {} });
    const all = listAccounts.run();
    for (const a of all) {
      queueTask.run({ input: { task: { kind: "inbox", account: a.id }, priority: "inbox" } });
      const last = calendars.find((c) => c.account === a.id);
      if (last?.state === "off" || (last && now - last.at < deps.calendarEvery)) continue;
      queueTask.run({ input: { task: { kind: "calendar", account: a.id }, priority: "quiet" } });
    }
    const since = now - watchFor;
    for (const box of watchedBoxes.run({ input: { since } })) {
      queueTask.run({ input: { task: { kind: "box", ...box }, priority: "inbox" } });
    }
    return { accounts: all.length };
  },
});

const quickBy = tag<readonly string[]>({ label: "sync.quickBy", default: ["google"] });

const quickHost = tag<string>({ label: "sync.quickHost", default: "gmail.googleapis.com" });

export const quickSync = operation({
  label: "sync.quick",
  depends: { listAccounts, throttle, queueTask, quickBy, quickHost },
  run: ({ listAccounts, throttle, queueTask, quickBy, quickHost }) => {
    const { pending, running } = throttle.jobs();
    if ([...pending, ...running].some((key) => !key.startsWith("index"))) return "busy" as const;
    if (throttle.state(quickHost).paused > 0) return "paused" as const;

    const quick = listAccounts.run().filter((a) => quickBy.includes(a.provider));
    for (const a of quick) {
      queueTask.run({ input: { task: { kind: "inbox", account: a.id }, priority: "quiet" } });
    }
    return quick.length > 0 ? ("queued" as const) : ("none" as const);
  },
});

export const pullBox = operation({
  label: "mail.pull.do",
  input: z.object({ box: z.string() }),
  depends: { boxOf, listAccounts, touchBox, queueTask, fresh, findEverywhere },
  run: async (deps, { input, clock }) => {
    if (input.box.startsWith("search:")) {
      const queued = await deps.findEverywhere.run({ input: { q: input.box.slice(7) } });
      return queued ? { kind: "queued" as const } : { kind: "fresh" as const };
    }
    const { account, folder } = deps.boxOf.run({ input: input.box });
    const known = deps.listAccounts.run().some((a) => a.id === account);
    if (!known || !account) {
      return { kind: "gone" as const, id: input.box };
    }

    const now = clock.currentTimeMillis();
    const box = deps.touchBox.run({ input: { account, folder, at: now, what: "viewed" } });
    if (folder === "INBOX" || now - box.synced_at < deps.fresh) return { kind: "fresh" as const };

    deps.queueTask.run({ input: { task: { kind: "box", account, folder }, priority: "view" } });
    return { kind: "queued" as const };
  },
});

const depthStep = tag<number>({ label: "sync.depthStep", default: 100 });

const depthMax = tag<number>({ label: "sync.depthMax", default: 5000 });

export const showMore = operation({
  label: "mail.more.do",
  input: z.object({ box: z.string() }),
  depends: {
    depthOf,
    setDepth,
    placesIn,
    markOlder,
    queueTask,
    depthStep,
    depthMax,
    invalidate: mailBoard.invalidate,
  },
  run: async (deps, { input }) => {
    const places = deps.placesIn.run({ input: input.box });
    if (input.box.startsWith("search:") || places.length === 0) {
      return { kind: "gone" as const, id: input.box };
    }

    const was = deps.depthOf.run({ input: input.box });
    const held = places.reduce((sum, p) => sum + p.count, 0);
    if (held <= was && places.every((p) => p.older === "end")) {
      return { kind: "end" as const, depth: was };
    }

    const depth = Math.min(deps.depthMax, was + deps.depthStep);
    deps.setDepth.run({ input: { box: input.box, depth } });
    const asked = held < depth ? places.filter((p) => p.older === "") : [];
    for (const p of asked) {
      deps.markOlder.run({ input: { account: p.account, folder: p.folder, state: "fetching" } });
      deps.queueTask.run({
        input: { task: { kind: "older", account: p.account, folder: p.folder }, priority: "view" },
      });
    }
    await deps.invalidate.run({ input: { messages: {}, pages: {} } });
    return { kind: "more" as const, depth, asked: asked.length };
  },
});
