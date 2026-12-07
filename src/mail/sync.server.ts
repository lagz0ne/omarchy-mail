import { operation, tag } from "@tinkered/core";
import { z } from "zod";

import { accessToken } from "./auth.server";
import { mailAction, mailBoard, provider, syncing } from "./contract";
import {
  googleFolderPull,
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
  imapFolderList,
  imapMark,
  imapPull,
  imapRaw,
  imapRaws,
} from "./imapmail.server";
import { announce } from "./notify.server";
import type { Pulled } from "./provider.server";
import { keepSource } from "./source.server";
import {
  meta,
  applySync,
  boxOf,
  flagMessage,
  listAccounts,
  loadFolders,
  missingSources,
  noteSync,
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
    cursor: z.string().nullable(),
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
    to: z.string().optional(),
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
            input: { account, folder: "INBOX", full: true, rows: pulled.rows, removed: [] },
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

    return (await imapPull.run({ input: { provider, access, user, folder } })).rows;
  },
});

export const syncAccount = operation({
  label: "sync.account",
  input: z.object({ id: z.string(), provider, user: z.string(), cursor: z.string().nullable() }),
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
    const rows = await folderPullBy.run({
      input: { provider, access, user, folder: input.folder },
    });
    applySync.run({ input: { ...input, full: true, rows, removed: [] } });
    touchBox.run({ input: { ...input, at: clock.currentTimeMillis(), what: "synced" } });
    return rows.length;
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

const priorities = tag<Readonly<Record<"view" | "inbox" | "ahead" | "later", number>>>({
  label: "sync.priorities",
  default: { view: 0, inbox: 1, ahead: 2, later: 3 },
});

const keepOnClose = tag<readonly string[]>({ label: "sync.keepOnClose", default: ["mark"] });

const task = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("inbox"), account: z.string() }),
  z.object({ kind: z.literal("box"), account: z.string(), folder: z.string() }),
  z.object({ kind: z.literal("ahead"), account: z.string() }),
  z.object({ kind: z.literal("counts"), account: z.string() }),
  z.object({
    kind: z.literal("mark"),
    account: z.string(),
    pids: z.array(z.string()),
    unread: z.boolean(),
  }),
]);

export const queueTask = operation({
  label: "sync.queue",
  input: z.object({ task, priority: z.enum(["view", "inbox", "ahead", "later"]) }),
  depends: { listAccounts, throttle, priorities, keepOnClose },
  run: ({ listAccounts, throttle, priorities, keepOnClose }, { input }) => {
    const owner = listAccounts.run().find((a) => a.id === input.task.account);
    if (!owner) return "gone" as const;

    const where =
      input.task.kind === "box"
        ? `:${input.task.folder}`
        : input.task.kind === "mark"
          ? `:${input.task.pids.join(",")}:${input.task.unread ? 1 : 0}`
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

const outcomeOf = operation({
  label: "sync.outcome",
  input: z.object({ done: z.unknown(), first: z.boolean() }),
  run: (_, { input }) => {
    const done = z
      .object({
        status: z.literal("success"),
        value: z.object({ cursor: z.string().nullable(), fresh: z.array(meta) }),
      })
      .safeParse(input.done);
    if (done.success) {
      const fresh = input.first ? [] : done.data.value.fresh;
      return { error: "", cursor: done.data.value.cursor, fresh };
    }

    const failure = z
      .object({
        error: z
          .object({
            kind: z.string().optional(),
            payload: z.object({ status: z.number().optional() }).passthrough().optional(),
          })
          .passthrough(),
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
    if (fresh.length) {
      await deps.announce.run({ input: { account: owner.id, email: owner.email, rows: fresh } });
    }
    await deps.invalidate.run({ input: { accounts: {}, messages: {}, folders: {} } });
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
  depends: { listAccounts, prefetchAccount, invalidate: mailBoard.invalidate },
  run: async ({ listAccounts, prefetchAccount, invalidate }, { input }) => {
    const owner = listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return 0;

    const fetched = await prefetchAccount.run({
      input: { id: owner.id, provider: owner.provider, user: owner.email },
    });
    if (fetched > 0) await invalidate.run({ input: { messages: {} } });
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

export const runJob = operation({
  label: "sync.job",
  input: z.custom<Job>(),
  depends: {
    syncInbox,
    syncBox,
    fetchAhead,
    countLater,
    markRemote,
    throttle,
    status: syncing.controller,
    invalidate: mailBoard.invalidate,
  },
  run: async (deps, { input, clock }) => {
    deps.status.set({ busy: true, at: deps.status.get().at });
    try {
      const job = task.parse(input.task);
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
      }
    } finally {
      deps.status.set({ busy: deps.throttle.size() > 1, at: clock.currentTimeMillis() });
    }
  },
});

export const syncAll = operation({
  label: "sync.all",
  depends: { listAccounts, watchedBoxes, queueTask, watchFor },
  run: ({ listAccounts, watchedBoxes, queueTask, watchFor }, { clock }) => {
    const all = listAccounts.run();
    for (const a of all) {
      queueTask.run({ input: { task: { kind: "inbox", account: a.id }, priority: "inbox" } });
    }
    const since = clock.currentTimeMillis() - watchFor;
    for (const box of watchedBoxes.run({ input: { since } })) {
      queueTask.run({ input: { task: { kind: "box", ...box }, priority: "inbox" } });
    }
    return { accounts: all.length };
  },
});

export const pullBox = operation({
  label: "mail.pull.do",
  input: z.object({ box: z.string() }),
  depends: { boxOf, listAccounts, touchBox, queueTask, fresh },
  run: (deps, { input, clock }) => {
    const { account, folder } = deps.boxOf.run({ input: input.box });
    const known = deps.listAccounts.run().some((a) => a.id === account);
    if (!known || !account || input.box.startsWith("search:")) {
      return { kind: "gone" as const, id: input.box };
    }

    const now = clock.currentTimeMillis();
    const box = deps.touchBox.run({ input: { account, folder, at: now, what: "viewed" } });
    if (folder === "INBOX" || now - box.synced_at < deps.fresh) return { kind: "fresh" as const };

    deps.queueTask.run({ input: { task: { kind: "box", account, folder }, priority: "view" } });
    return { kind: "queued" as const };
  },
});
