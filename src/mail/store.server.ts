import { Database } from "bun:sqlite";

import { capsule, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { type Account, folderKind, type FolderRow, provider, type Row } from "./contract";

const schema = tag<string>({
  label: "store.schema",
  default: `
create table if not exists accounts (
  id text primary key, provider text not null, email text not null, name text not null,
  cursor text, synced_at integer not null default 0, error text not null default ''
);
create table if not exists messages (
  account text not null, pid text not null, thread text not null,
  from_name text not null, from_addr text not null, subject text not null, snippet text not null,
  date integer not null, unread integer not null, starred integer not null, attach integer not null,
  primary key (account, pid)
);
create index if not exists messages_date on messages (date desc);
create table if not exists raws (
  account text not null, pid text not null, mime blob not null, primary key (account, pid)
);
create virtual table if not exists search using fts5(
  account unindexed, pid unindexed, head, body, tokenize = "unicode61 remove_diacritics 2"
);
create table if not exists folders (
  account text not null, id text not null, name text not null, kind text not null,
  position integer not null, primary key (account, id)
);
create table if not exists trusted (domain text primary key, at integer not null);
create table if not exists prefs (key text primary key, value text not null);
create table if not exists sends (key text primary key, state text not null, at integer not null);
create table if not exists icons (
  domain text primary key, type text not null, bytes blob not null, at integer not null
);
create table if not exists hits (
  q text not null, account text not null, pid text not null, at integer not null,
  primary key (q, account, pid)
);
create table if not exists searches (
  q text not null, account text not null, state text not null, found integer not null,
  at integer not null, primary key (q, account)
);
create table if not exists chunks (
  account text not null, pid text not null, seq integer not null, text text not null, vec blob,
  primary key (account, pid, seq)
);
create table if not exists boxes (
  account text not null, folder text not null, synced_at integer not null default 0,
  viewed_at integer not null default 0, primary key (account, folder)
);
create table if not exists pages (box text primary key, depth integer not null);
create table if not exists routes (
  id text primary key, kind text not null, who text not null, host text not null,
  target text not null, at integer not null, used integer not null default 0,
  hits integer not null default 0
);
create table if not exists recipes (id text primary key, body text not null, at integer not null);
create table if not exists events (
  account text not null, id text not null, calendar text not null, calendar_name text not null,
  color text not null, uid text not null, title text not null, start integer not null,
  end integer not null, all_day integer not null, location text not null, call text not null,
  answer text not null, organizer text not null, repeats integer not null, mine integer not null,
  primary key (account, id)
);
create index if not exists events_start on events (start);
create table if not exists calendar_states (
  account text primary key, state text not null, error text not null, at integer not null
);
create table if not exists fired (
  account text not null, pid text not null, what text not null, at integer not null,
  primary key (account, pid)
);
`,
});

const migrations = tag<readonly string[]>({
  label: "store.migrations",
  default: [
    `alter table messages rename to messages_v0;
     create table messages (
       account text not null, folder text not null, pid text not null, thread text not null,
       from_name text not null, from_addr text not null, subject text not null,
       snippet text not null, date integer not null, unread integer not null,
       starred integer not null, attach integer not null,
       primary key (account, folder, pid)
     );
     insert into messages select account, 'INBOX', pid, thread, from_name, from_addr, subject,
       snippet, date, unread, starred, attach from messages_v0;
     drop table messages_v0;
     drop index if exists messages_date;
     create index messages_date on messages (date desc);`,
    `alter table messages add column rcpt text not null default '';
     update accounts set cursor = null;`,
    `update accounts set cursor = null where provider = 'google';`,
    `alter table folders add column unread integer not null default 0;
     alter table folders add column total integer not null default 0;`,
    `alter table boxes add column older text not null default '';`,
  ],
});

const file = tag<string>({ label: "store.file" });

export const store = capsule({
  label: "store",
  config: { file: file.required, schema, migrations },
  hooks: {
    async start({ config, next, defer }) {
      await next();
      const db = new Database(config.file, { create: true, strict: true });

      db.run("pragma journal_mode = wal");
      db.exec(config.schema);
      const { user_version: done } = z
        .object({ user_version: z.number() })
        .parse(db.query("pragma user_version").get());
      db.transaction(() => {
        config.migrations.slice(done).forEach((step) => db.exec(step));
        db.exec(`pragma user_version = ${config.migrations.length}`);
      })();
      defer(() => db.close());
      return db;
    },
  },
});

const bodyMax = tag<number>({ label: "store.bodyMax", default: 20_000 });

export const meta = z.object({
  pid: z.string(),
  thread: z.string(),
  fromName: z.string(),
  fromAddr: z.string(),
  subject: z.string(),
  snippet: z.string(),
  date: z.number(),
  unread: z.boolean(),
  starred: z.boolean(),
  attach: z.boolean(),
  rcpt: z.string(),
});

export type Meta = z.infer<typeof meta>;

export const addressesOf = operation({
  label: "store.addresses",
  input: z.array(z.string()),
  run: (_, { input }) =>
    [
      ...new Set(
        input.flatMap((text) =>
          [...text.matchAll(/[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g)].map((m) => m[0].toLowerCase()),
        ),
      ),
    ].join(","),
});

const accountRow = z.object({
  id: z.string(),
  provider,
  email: z.string(),
  name: z.string(),
  cursor: z.nullable(z.string()),
  synced_at: z.number(),
  error: z.string(),
});

const messageRow = z.object({
  account: z.string(),
  folder: z.string(),
  pid: z.string(),
  thread: z.string(),
  from_name: z.string(),
  from_addr: z.string(),
  subject: z.string(),
  snippet: z.string(),
  date: z.number(),
  unread: z.number(),
  starred: z.number(),
  attach: z.number(),
  rcpt: z.string(),
});

export const foldText = operation({
  label: "store.fold",
  input: z.array(z.string()),
  run: (_, { input }) =>
    input.map((text) =>
      text
        .normalize("NFD")
        .replaceAll(/\p{M}/gu, "")
        .replaceAll(/[đĐ]/g, "d")
        .toLowerCase(),
    ),
});

export const listAccounts = operation({
  label: "store.accounts",
  depends: { db: store },
  run: ({ db }) =>
    z.array(accountRow).parse(db.query("select * from accounts order by email").all()),
});

export const loadAccounts = operation({
  label: "store.accounts.load",
  input: z.object({}),
  depends: { listAccounts },
  run: ({ listAccounts }): Account[] => {
    const list = listAccounts.run();
    const domains = list.map((a) => a.email.slice(a.email.indexOf("@") + 1));
    return list.map((a, i) => {
      const domain = domains[i] ?? "";
      const shared = domains.filter((d) => d === domain).length > 1;
      return {
        id: a.id,
        provider: a.provider,
        email: a.email,
        name: a.name,
        syncedAt: a.synced_at,
        error: a.error,
        hue: i % 5,
        label: shared ? a.email.slice(0, a.email.indexOf("@")) : domain,
      };
    });
  },
});

export const saveAccount = operation({
  label: "store.account.save",
  input: z.object({ id: z.string(), provider, email: z.string(), name: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query(
      `insert into accounts (id, provider, email, name) values ($id, $provider, $email, $name)
       on conflict (id) do update set name = excluded.name, error = ''`,
    ).run({ $id: input.id, $provider: input.provider, $email: input.email, $name: input.name });
  },
});

export const dropAccount = operation({
  label: "store.account.drop",
  input: z.object({ id: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const found = db.query("delete from accounts where id = $id").run({ $id: input.id });
    if (found.changes === 0) return { kind: "gone" as const, id: input.id };

    db.query("delete from messages where account = $id").run({ $id: input.id });
    db.query("delete from raws where account = $id").run({ $id: input.id });
    db.query("delete from search where account = $id").run({ $id: input.id });
    db.query("delete from folders where account = $id").run({ $id: input.id });
    db.query("delete from boxes where account = $id").run({ $id: input.id });
    db.query("delete from hits where account = $id").run({ $id: input.id });
    db.query("delete from chunks where account = $id").run({ $id: input.id });
    db.query("delete from searches where account = $id").run({ $id: input.id });
    db.query("delete from events where account = $id").run({ $id: input.id });
    db.query("delete from calendar_states where account = $id").run({ $id: input.id });
    return { kind: "removed" as const };
  },
});

export const noteSync = operation({
  label: "store.account.synced",
  input: z.object({
    id: z.string(),
    cursor: z.nullable(z.string()),
    at: z.number(),
    error: z.string(),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query(
      `update accounts set cursor = coalesce($cursor, cursor), synced_at = $at, error = $error
       where id = $id`,
    ).run({ $id: input.id, $cursor: input.cursor, $at: input.at, $error: input.error });
  },
});

export const applySync = operation({
  label: "store.apply",
  input: z.object({
    account: z.string(),
    folder: z.string(),
    full: z.boolean(),
    floor: z.optional(z.number()),
    rows: z.array(meta),
    removed: z.array(z.string()),
  }),
  depends: { db: store, foldText },
  run: ({ db, foldText }, { input }) => {
    const heads = foldText.run({
      input: input.rows.map((m) => `${m.subject} ${m.fromName} ${m.fromAddr} ${m.snippet}`),
    });
    const head = db.query("update search set head = $head where account = $account and pid = $pid");
    const fresh = db.query("insert into search values ($account, $pid, $head, '')");
    const box = { $account: input.account, $folder: input.folder };

    const put = db.query(
      `insert or replace into messages values ($account, $folder, $pid, $thread, $fromName,
       $fromAddr, $subject, $snippet, $date, $unread, $starred, $attach, $rcpt)`,
    );
    const drop = db.query(
      "delete from messages where account = $account and folder = $folder and pid = $pid",
    );
    const known = db.query("select 1 from messages where account = $account and pid = $pid");
    const arrived = input.rows.filter(
      (m) => m.unread && known.get({ $account: input.account, $pid: m.pid }) === null,
    );

    db.transaction(() => {
      if (input.full) {
        db.query(
          "delete from messages where account = $account and folder = $folder and date >= $floor",
        ).run({ ...box, $floor: input.floor ?? 0 });
      }
      for (const m of input.rows) {
        put.run({
          ...box,
          $pid: m.pid,
          $thread: m.thread,
          $fromName: m.fromName,
          $fromAddr: m.fromAddr,
          $subject: m.subject,
          $snippet: m.snippet,
          $date: m.date,
          $unread: Number(m.unread),
          $starred: Number(m.starred),
          $attach: Number(m.attach),
          $rcpt: m.rcpt,
        });
      }
      input.rows.forEach((m, i) => {
        const key = { $account: input.account, $pid: m.pid, $head: heads[i] ?? "" };
        if (head.run(key).changes === 0) fresh.run(key);
      });
      for (const pid of input.removed) drop.run({ ...box, $pid: pid });
      db.query(
        `delete from search where account = $account
         and pid not in (select pid from messages where account = $account)`,
      ).run({ $account: input.account });

      db.query(
        `delete from chunks where account = $account
         and pid not in (select pid from messages where account = $account)`,
      ).run({ $account: input.account });
    })();
    return { count: input.rows.length, fresh: arrived };
  },
});

export const ownAddresses = operation({
  label: "store.own",
  depends: { db: store },
  run: ({ db }) => {
    const found = z.array(z.object({ account: z.string(), addr: z.string() })).parse(
      db
        .query(
          `select id as account, lower(email) as addr from accounts
             union select m.account, lower(m.from_addr) from messages m
             join folders f on f.account = m.account and f.id = m.folder where f.kind = 'sent'`,
        )
        .all(),
    );
    const own = new Map<string, string[]>();
    for (const f of found) own.set(f.account, [...(own.get(f.account) ?? []), f.addr]);
    return own;
  },
});

export const aliasOf = operation({
  label: "store.alias",
  input: z.object({ email: z.string(), own: z.array(z.string()), rcpt: z.string() }),
  run: (_, { input }) => {
    const email = input.email.toLowerCase();
    const list = input.rcpt.split(",").filter(Boolean);
    if (list.includes(email)) return "";

    const at = email.lastIndexOf("@");
    const plus = `${email.slice(0, at)}+`;
    const domain = email.slice(at);
    return (
      list.find((a) => input.own.includes(a) || (a.startsWith(plus) && a.endsWith(domain))) ?? ""
    );
  },
});

const rowsOf = operation({
  label: "store.rows",
  input: z.object({ box: z.string(), found: z.array(messageRow) }),
  depends: { db: store, ownAddresses, aliasOf },
  run: ({ db, ownAddresses, aliasOf }, { input }): Row[] => {
    const own = ownAddresses.run();
    const emails = new Map(
      z
        .array(z.object({ id: z.string(), email: z.string() }))
        .parse(db.query("select id, email from accounts").all())
        .map((a) => [a.id, a.email]),
    );
    return input.found.map((m) => ({
      box: input.box,
      id: `${m.account}:${m.pid}`,
      account: m.account,
      thread: m.thread,
      fromName: m.from_name,
      fromAddr: m.from_addr,
      subject: m.subject,
      snippet: m.snippet,
      date: m.date,
      unread: m.unread === 1,
      starred: m.starred === 1,
      attach: m.attach === 1,
      alias: aliasOf.run({
        input: { email: emails.get(m.account) ?? "", own: own.get(m.account) ?? [], rcpt: m.rcpt },
      }),
    }));
  },
});

const matchOf = operation({
  label: "store.match",
  input: z.string(),
  depends: { foldText },
  run: ({ foldText }, { input }) => {
    const [folded = ""] = foldText.run({ input: [input] });
    const words = folded.split(/[^\p{L}\p{N}@._-]+/u).filter(Boolean);
    return words.map((w) => `"${w}"*`).join(" ");
  },
});

export const searchKey = operation({
  label: "store.searchKey",
  input: z.string(),
  run: (_, { input }) => input.trim().replace(/\s+/g, " ").toLowerCase(),
});

export const foundFolder = tag<string>({ label: "store.foundFolder", default: "~found" });

const hitsKeep = tag<number>({ label: "store.hitsKeep", default: 7 * 86_400_000 });

export const keepHits = operation({
  label: "store.hits.keep",
  input: z.object({ account: z.string(), q: z.string(), rows: z.array(meta), at: z.number() }),
  depends: { db: store, applySync, foundFolder, hitsKeep },
  run: ({ db, applySync, foundFolder, hitsKeep }, { input }) => {
    applySync.run({
      input: {
        account: input.account,
        folder: foundFolder,
        full: false,
        rows: input.rows,
        removed: [],
      },
    });
    const put = db.query("insert or replace into hits values ($q, $account, $pid, $at)");
    db.transaction(() => {
      db.query("delete from hits where q = $q and account = $account").run({
        $q: input.q,
        $account: input.account,
      });
      for (const m of input.rows) {
        put.run({ $q: input.q, $account: input.account, $pid: m.pid, $at: input.at });
      }
      db.query("delete from hits where at < $before").run({ $before: input.at - hitsKeep });
      db.query("delete from searches where at < $before").run({ $before: input.at - hitsKeep });
      db.query(
        `delete from messages where folder = $found and not exists (select 1 from hits h
           where h.account = messages.account and h.pid = messages.pid)`,
      ).run({ $found: foundFolder });
    })();
    return input.rows.length;
  },
});

export const searchStates = ["searching", "done", "failed"] as const;

const searchRow = z.object({
  q: z.string(),
  account: z.string(),
  state: z.enum(searchStates),
  found: z.number(),
  at: z.number(),
});

export type SearchRow = z.infer<typeof searchRow>;

export const noteSearch = operation({
  label: "store.search.note",
  input: searchRow,
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query("insert or replace into searches values ($q, $account, $state, $found, $at)").run({
      $q: input.q,
      $account: input.account,
      $state: input.state,
      $found: input.found,
      $at: input.at,
    });
    return input;
  },
});

export const loadSearches = operation({
  label: "store.searches.load",
  input: z.object({ q: z.optional(z.string()) }),
  depends: { db: store, searchKey },
  run: ({ db, searchKey }, { input }): SearchRow[] =>
    z.array(searchRow).parse(
      db.query("select * from searches where ($all or q = $q) order by account").all({
        $all: Number(input.q === undefined),
        $q: searchKey.run({ input: input.q ?? "" }),
      }),
    ),
});

const filter = z.object({
  account: z.nullable(z.string()),
  folder: z.nullable(z.string()),
  since: z.optional(z.number()),
  until: z.optional(z.number()),
  from: z.optional(z.string()),
  unread: z.optional(z.boolean()),
  q: z.optional(z.string()),
});

export type MailFilter = z.input<typeof filter>;

const filterWhere = tag<string>({
  label: "store.filterWhere",
  default: `($anyAccount or m.account = $account) and ($anyFolder or m.folder = $folder)
    and m.date >= $since and m.date < $until
    and ($from = '' or lower(m.from_addr) like $from or lower(m.from_name) like $from)
    and ($unread = 0 or m.unread = 1)
    and ($match = '' or exists (select 1 from search s
      where s.account = m.account and s.pid = m.pid and search match $match)
      or exists (select 1 from hits h where h.q = $q and h.account = m.account and h.pid = m.pid))`,
});

const placeParams = operation({
  label: "store.placeParams",
  input: z.pick(filter, { account: true, folder: true }),
  run: (_, { input }) => ({
    $anyAccount: Number(input.account === null),
    $account: input.account ?? "",
    $anyFolder: Number(input.folder === null),
    $folder: input.folder ?? "",
  }),
});

const filterParams = operation({
  label: "store.filterParams",
  input: filter,
  depends: { matchOf, placeParams, searchKey },
  run: ({ matchOf, placeParams, searchKey }, { input }) => ({
    ...placeParams.run({ input }),
    $since: input.since ?? 0,
    $until: input.until ?? Number.MAX_SAFE_INTEGER,
    $from: input.from ? `%${input.from.toLowerCase()}%` : "",
    $unread: Number(input.unread ?? false),
    $match: input.q ? matchOf.run({ input: input.q }) || '""' : "",
    $q: searchKey.run({ input: input.q ?? "" }),
  }),
});

export const windowMessages = operation({
  label: "store.window",
  input: z.object({ filter, limit: z.int().check(z.minimum(1), z.maximum(500)) }),
  depends: { db: store, filterParams, filterWhere, rowsOf },
  run: ({ db, filterParams, filterWhere, rowsOf }, { input }) => {
    const found = db
      .query(
        `select m.* from messages m where ${filterWhere}
         group by m.account, m.pid order by m.date desc limit $limit`,
      )
      .all({ ...filterParams.run({ input: input.filter }), $limit: input.limit + 1 });
    const rows = rowsOf.run({ input: { box: "", found: z.array(messageRow).parse(found) } });
    return { rows: rows.slice(0, input.limit), more: rows.length > input.limit };
  },
});

const senderRow = z.object({
  from_addr: z.string(),
  from_name: z.string(),
  count: z.number(),
  unread: z.number(),
  latest: z.number(),
  subject: z.string(),
});

export const overviewMessages = operation({
  label: "store.overview",
  input: z.object({ filter, senders: z.int().check(z.minimum(1), z.maximum(200)) }),
  depends: { db: store, filterParams, filterWhere },
  run: ({ db, filterParams, filterWhere }, { input }) => {
    const params = filterParams.run({ input: input.filter });

    const scoped = `with f as (select m.* from messages m where ${filterWhere}
      group by m.account, m.pid)`;
    const totals = z
      .object({ total: z.number(), unread: z.nullable(z.number()) })
      .parse(db.query(`${scoped} select count(*) total, sum(unread) unread from f`).get(params));
    const accounts = z
      .array(z.object({ account: z.string(), count: z.number(), unread: z.number() }))
      .parse(
        db
          .query(
            `${scoped} select account, count(*) count, sum(unread) unread from f
             group by account order by count desc`,
          )
          .all(params),
      );
    const senders = z.array(senderRow).parse(
      db
        .query(
          `${scoped} select from_addr, max(from_name) from_name, count(*) count,
             sum(unread) unread, max(date) latest,
             (select subject from f g where g.from_addr = f.from_addr order by date desc limit 1) subject
           from f group by lower(from_addr) order by count desc, latest desc limit $senders`,
        )
        .all({ ...params, $senders: input.senders }),
    );
    return { total: totals.total, unread: totals.unread ?? 0, accounts, senders };
  },
});

export const boxOf = operation({
  label: "store.box",
  input: z.string(),
  run: (_, { input }) => {
    const at = input.indexOf("~");
    if (input === "all") return { account: null, folder: "INBOX" };

    return at < 0
      ? { account: input, folder: "INBOX" }
      : { account: input.slice(0, at), folder: input.slice(at + 1) };
  },
});

export const loadMessages = operation({
  label: "store.messages.load",
  input: z.object({
    box: z.string(),
    order: z.optional(z.enum(["-date"])),
    limit: z.optional(z.int().check(z.minimum(1), z.maximum(5000))),
  }),
  depends: { db: store, rowsOf, boxOf },
  run: ({ db, rowsOf, boxOf }, { input }): Row[] => {
    const limit = input.limit ?? 100;
    const { account, folder } = boxOf.run({ input: input.box });
    const found = db
      .query(
        `select * from messages where folder = $folder and ($all or account = $account)
         order by date desc limit $limit`,
      )
      .all({
        $all: Number(account === null),
        $account: account,
        $folder: folder,
        $limit: limit,
      });
    return rowsOf.run({ input: { box: input.box, found: z.array(messageRow).parse(found) } });
  },
});

export const folder = z.object({ id: z.string(), name: z.string(), kind: folderKind });

export type Folder = z.infer<typeof folder>;

export const saveFolders = operation({
  label: "store.folders.save",
  input: z.object({ account: z.string(), folders: z.array(folder) }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const kept = new Map(
      z
        .array(z.object({ id: z.string(), unread: z.number(), total: z.number() }))
        .parse(
          db
            .query("select id, unread, total from folders where account = $account")
            .all({ $account: input.account }),
        )
        .map((c) => [c.id, c]),
    );
    const put = db.query(
      "insert into folders values ($account, $id, $name, $kind, $position, $unread, $total)",
    );
    db.transaction(() => {
      db.query("delete from folders where account = $account").run({ $account: input.account });
      input.folders.forEach((f, position) =>
        put.run({
          $account: input.account,
          $id: f.id,
          $name: f.name,
          $kind: f.kind,
          $position: position,
          $unread: kept.get(f.id)?.unread ?? 0,
          $total: kept.get(f.id)?.total ?? 0,
        }),
      );
    })();
  },
});

export const folderCount = z.object({ id: z.string(), unread: z.number(), total: z.number() });

export type FolderCount = z.infer<typeof folderCount>;

export const saveCounts = operation({
  label: "store.folders.counts",
  input: z.object({ account: z.string(), counts: z.array(folderCount) }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const put = db.query(
      "update folders set unread = $unread, total = $total where account = $account and id = $id",
    );
    db.transaction(() =>
      input.counts.forEach((c) =>
        put.run({ $account: input.account, $id: c.id, $unread: c.unread, $total: c.total }),
      ),
    )();
  },
});

const folderRow = z.object({
  account: z.string(),
  id: z.string(),
  name: z.string(),
  kind: folderKind,
  unread: z.number(),
  total: z.number(),
  shown: z.pipe(
    z.number(),
    z.transform((n) => n === 1),
  ),
});

export const loadFolders = operation({
  label: "store.folders.load",
  input: z.object({ account: z.optional(z.string()) }),
  depends: { db: store },
  run: ({ db }, { input }): FolderRow[] =>
    z.array(folderRow).parse(
      db
        .query(
          `select f.account, f.id, f.name, f.kind, f.unread, f.total,
               case when f.kind = 'inbox' then 1
                 else coalesce(p.value = 'on', f.kind = 'spam') end as shown
             from folders f left join prefs p on p.key = 'folder:' || f.account || '~' || f.id
             where ($all or f.account = $account) order by f.account, f.position`,
        )
        .all({ $all: Number(input.account === undefined), $account: input.account ?? "" }),
    ),
});

export const touchBox = operation({
  label: "store.box.touch",
  input: z.object({
    account: z.string(),
    folder: z.string(),
    at: z.number(),
    what: z.enum(["viewed", "synced"]),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const column = input.what === "viewed" ? "viewed_at" : "synced_at";
    db.query(
      `insert into boxes (account, folder, ${column}) values ($account, $folder, $at)
       on conflict (account, folder) do update set ${column} = $at`,
    ).run({ $account: input.account, $folder: input.folder, $at: input.at });
    return z
      .object({ synced_at: z.number(), viewed_at: z.number() })
      .parse(
        db
          .query(
            "select synced_at, viewed_at from boxes where account = $account and folder = $folder",
          )
          .get({ $account: input.account, $folder: input.folder }),
      );
  },
});

export const watchedBoxes = operation({
  label: "store.boxes.watched",
  input: z.object({ since: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    z
      .array(z.object({ account: z.string(), folder: z.string() }))
      .parse(
        db
          .query(
            "select account, folder from boxes where viewed_at >= $since and folder != 'INBOX'",
          )
          .all({ $since: input.since }),
      ),
});

export const indexBody = operation({
  label: "store.body.index",
  input: z.object({ account: z.string(), pid: z.string(), text: z.string() }),
  depends: { db: store, foldText, bodyMax },
  run: ({ db, foldText, bodyMax }, { input }) => {
    const [body = ""] = foldText.run({ input: [input.text.slice(0, bodyMax)] });
    db.query("update search set body = $body where account = $account and pid = $pid").run({
      $account: input.account,
      $pid: input.pid,
      $body: body,
    });
  },
});

export const missingSources = operation({
  label: "store.raws.missing",
  input: z.object({ account: z.string(), limit: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    z
      .array(z.object({ pid: z.string() }))
      .parse(
        db
          .query(
            `select pid from messages m where account = $account and not exists
             (select 1 from raws r where r.account = m.account and r.pid = m.pid)
             group by pid order by max(unread) desc, max(date) desc limit $limit`,
          )
          .all({ $account: input.account, $limit: input.limit }),
      )
      .map((r) => r.pid),
});

export const findMessage = operation({
  label: "store.message.find",
  input: z.object({ account: z.string(), pid: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const found = db
      .query(
        `select unread, starred, from_addr, subject, thread, folder, date from messages
         where account = $account and pid = $pid order by folder = 'INBOX' desc limit 1`,
      )
      .get({ $account: input.account, $pid: input.pid });
    return found === null
      ? null
      : z
          .object({
            unread: z.number(),
            starred: z.number(),
            from_addr: z.string(),
            subject: z.string(),
            thread: z.string(),
            folder: z.string(),
            date: z.number(),
          })
          .parse(found);
  },
});

export const newerIn = operation({
  label: "store.newerIn",
  input: z.object({ account: z.nullable(z.string()), folder: z.string(), date: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    z.object({ n: z.number() }).parse(
      db
        .query(
          `select count(*) n from messages where folder = $folder
             and ($all or account = $account) and date > $date`,
        )
        .get({
          $all: Number(input.account === null),
          $account: input.account ?? "",
          $folder: input.folder,
          $date: input.date,
        }),
    ).n,
});

const threadLimit = tag<number>({ label: "store.threadLimit", default: 30 });

export const threadRows = operation({
  label: "store.thread",
  input: z.object({ account: z.string(), thread: z.string() }),
  depends: { db: store, threadLimit },
  run: ({ db, threadLimit }, { input }) =>
    z
      .array(
        z.object({
          pid: z.string(),
          from_name: z.string(),
          from_addr: z.string(),
          date: z.number(),
          unread: z.number(),
        }),
      )
      .parse(
        db
          .query(
            `select pid, from_name, from_addr, max(date) as date, max(unread) as unread from messages
             where account = $account and thread = $thread group by pid order by date asc limit $limit`,
          )
          .all({ $account: input.account, $thread: input.thread, $limit: threadLimit }),
      ),
});

export const flagMessage = operation({
  label: "store.message.flag",
  input: z.object({ account: z.string(), pid: z.string(), unread: z.boolean() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const params = { $account: input.account, $pid: input.pid, $unread: Number(input.unread) };
    db.transaction(() => {
      db.query(
        `update folders set unread = max(0, unread + (case when $unread = 1 then 1 else -1 end))
         where account = $account and id in (
           select folder from messages where account = $account and pid = $pid and unread != $unread
         )`,
      ).run(params);
      db.query("update messages set unread = $unread where account = $account and pid = $pid").run(
        params,
      );
    })();
  },
});

export const readRaw = operation({
  label: "store.raw.read",
  input: z.object({ account: z.string(), pid: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const found = db
      .query("select mime from raws where account = $account and pid = $pid")
      .get({ $account: input.account, $pid: input.pid });
    return found === null ? null : z.object({ mime: z.instanceof(Uint8Array) }).parse(found).mime;
  },
});

export const keepRaw = operation({
  label: "store.raw.keep",
  input: z.object({ account: z.string(), pid: z.string(), mime: z.instanceof(Uint8Array) }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query("insert or replace into raws values ($account, $pid, $mime)").run({
      $account: input.account,
      $pid: input.pid,
      $mime: input.mime,
    });
  },
});

export const trustDomain = operation({
  label: "store.trust",
  input: z.object({ domain: z.string().check(z.minLength(1)), trust: z.boolean(), at: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const key = { $domain: input.domain.toLowerCase() };
    if (input.trust) {
      db.query("insert or replace into trusted values ($domain, $at)").run({
        ...key,
        $at: input.at,
      });
      return { kind: "trusted" as const };
    }

    db.query("delete from trusted where domain = $domain").run(key);
    return { kind: "untrusted" as const };
  },
});

export const isTrusted = operation({
  label: "store.trusted.is",
  input: z.object({ domain: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    db
      .query("select 1 from trusted where domain = $domain")
      .get({ $domain: input.domain.toLowerCase() }) !== null,
});

export const loadTrusted = operation({
  label: "store.trusted.load",
  input: z.object({}),
  depends: { db: store },
  run: ({ db }) =>
    z
      .array(z.object({ domain: z.string(), at: z.number() }))
      .parse(db.query("select domain, at from trusted order by domain").all()),
});

export const claimSend = operation({
  label: "store.send.claim",
  input: z.object({ key: z.string(), at: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const put = db
      .query("insert or ignore into sends values ($key, 'sending', $at)")
      .run({ $key: input.key, $at: input.at });
    if (put.changes === 1) return "claimed" as const;

    const was = z
      .object({ state: z.enum(["sending", "sent"]) })
      .parse(db.query("select state from sends where key = $key").get({ $key: input.key }));
    return was.state;
  },
});

export const finishSend = operation({
  label: "store.send.finish",
  input: z.object({ key: z.string(), sent: z.boolean() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const step = input.sent
      ? "update sends set state = 'sent' where key = $key"
      : "delete from sends where key = $key";
    db.query(step).run({ $key: input.key });
  },
});

export const loadPrefs = operation({
  label: "store.prefs.load",
  input: z.object({}),
  depends: { db: store },
  run: ({ db }) =>
    z
      .array(z.object({ key: z.string(), value: z.string() }))
      .parse(db.query("select key, value from prefs order by key").all()),
});

export const setPref = operation({
  label: "store.pref.set",
  input: z.object({ key: z.string().check(z.minLength(1)), value: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query("insert or replace into prefs values ($key, $value)").run({
      $key: input.key,
      $value: input.value,
    });
  },
});

export const placesOf = operation({
  label: "store.places",
  input: z.object({ account: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    Object.fromEntries(
      z
        .array(z.object({ id: z.string(), kind: folderKind }))
        .parse(
          db
            .query("select id, kind from folders where account = $account")
            .all({ $account: input.account }),
        )
        .map((f) => [f.kind, f.id]),
    ),
});

export const applyAct = operation({
  label: "store.act",
  input: z.object({
    account: z.string(),
    pid: z.string(),
    from: z.string(),
    action: z.enum(["archive", "trash", "spam", "inbox", "star", "unstar", "move"]),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const key = { $account: input.account, $pid: input.pid };
    const stars: Record<string, number> = { star: 1, unstar: 0 };
    const starred = stars[input.action];
    if (starred !== undefined) {
      db.query("update messages set starred = $on where account = $account and pid = $pid").run({
        ...key,
        $on: starred,
      });
      return "starred" as const;
    }

    const everywhere = input.action === "trash" || input.action === "spam";
    db.query(
      `delete from messages where account = $account and pid = $pid
       and ($everywhere or folder = $from)`,
    ).run({ ...key, $everywhere: Number(everywhere), $from: input.from });
    return "moved" as const;
  },
});

const chunking = tag<{ readonly size: number; readonly most: number }>({
  label: "store.chunking",
  default: { size: 900, most: 4 },
});

export const keepChunks = operation({
  label: "store.chunks.keep",
  input: z.object({ account: z.string(), pid: z.string(), text: z.string() }),
  depends: { db: store, chunking },
  run: ({ db, chunking }, { input }) => {
    const lines = input.text.split(/\r?\n/);
    const quoted = lines.findIndex((l) =>
      /^(on .+ wrote:|-----original message-----)$/i.test(l.trim()),
    );
    const kept = (quoted > 0 ? lines.slice(0, quoted) : lines)
      .filter((l) => !l.trimStart().startsWith(">"))
      .join(" ")
      .replaceAll(/https?:\/\/\S+/g, " ")
      .replaceAll(/<!--[\s\S]*?-->|<!--\[if[^\]]*\]>|<!\[endif\]-->|\[if [^\]]*\]/g, " ")
      .replaceAll(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) =>
        e === "amp" ? "&" : e === "lt" ? "<" : e === "gt" ? ">" : e === "nbsp" ? " " : "'",
      )
      .replaceAll(/&#?\w+;/g, " ")
      .replaceAll(/[\u200b-\u200f\u00ad\u034f\ufeff]/g, "")
      .replaceAll(/([^\p{L}\p{N}\s])(\s*\1){2,}/gu, "$1")
      .replaceAll(/\s+/g, " ")
      .trim();

    const parts: string[] = [];
    for (let at = 0; at < kept.length && parts.length < chunking.most;) {
      const cut = kept.lastIndexOf(" ", at + chunking.size);
      const end = at + chunking.size >= kept.length || cut <= at ? at + chunking.size : cut;
      parts.push(kept.slice(at, end).trim());
      at = end;
    }
    const texts = parts.length ? parts : [""];

    const put = db.query("insert into chunks values ($account, $pid, $seq, $text, null)");
    db.transaction(() => {
      db.query("delete from chunks where account = $account and pid = $pid").run({
        $account: input.account,
        $pid: input.pid,
      });
      texts.forEach((text, seq) =>
        put.run({ $account: input.account, $pid: input.pid, $seq: seq, $text: text }),
      );
    })();
    return texts.length;
  },
});

export const unchunked = operation({
  label: "store.chunks.unchunked",
  input: z.object({ limit: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    z
      .array(z.object({ account: z.string(), pid: z.string(), mime: z.instanceof(Uint8Array) }))
      .parse(
        db
          .query(
            `select r.account, r.pid, r.mime from raws r
           where not exists (select 1 from chunks c where c.account = r.account and c.pid = r.pid)
             and exists (select 1 from messages m where m.account = r.account and m.pid = r.pid)
           limit $limit`,
          )
          .all({ $limit: input.limit }),
      ),
});

const pendingRow = z.object({
  account: z.string(),
  pid: z.string(),
  seq: z.number(),
  text: z.string(),
  subject: z.string(),
  from_name: z.string(),
});

export const pendingChunks = operation({
  label: "store.chunks.pending",
  input: z.object({ limit: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    z.array(pendingRow).parse(
      db
        .query(
          `select c.account, c.pid, c.seq, c.text, max(m.subject) subject, max(m.from_name) from_name
           from chunks c join messages m on m.account = c.account and m.pid = c.pid
           where c.vec is null group by c.account, c.pid, c.seq
           order by max(m.date) desc limit $limit`,
        )
        .all({ $limit: input.limit }),
    ),
});

export const saveVectors = operation({
  label: "store.chunks.vectors",
  input: z.object({
    rows: z.array(
      z.object({
        account: z.string(),
        pid: z.string(),
        seq: z.number(),
        vec: z.instanceof(Float32Array),
      }),
    ),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const put = db.query(
      "update chunks set vec = $vec where account = $account and pid = $pid and seq = $seq",
    );
    db.transaction(() => {
      for (const r of input.rows) {
        put.run({
          $account: r.account,
          $pid: r.pid,
          $seq: r.seq,
          $vec: new Uint8Array(r.vec.buffer, r.vec.byteOffset, r.vec.byteLength),
        });
      }
    })();
    return input.rows.length;
  },
});

export const nearestChunks = operation({
  label: "store.chunks.nearest",
  input: z.object({
    vec: z.instanceof(Float32Array),
    limit: z.number(),
    account: z.optional(z.string()),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const rows = z
      .array(
        z.object({
          account: z.string(),
          pid: z.string(),
          seq: z.number(),
          text: z.string(),
          vec: z.instanceof(Uint8Array),
        }),
      )
      .parse(
        db
          .query(
            `select account, pid, seq, text, vec from chunks
             where vec is not null and ($any or account = $account)`,
          )
          .all({ $any: Number(input.account === undefined), $account: input.account ?? "" }),
      );
    const q = input.vec;
    const best = new Map<
      string,
      { account: string; pid: string; seq: number; text: string; score: number }
    >();
    for (const r of rows) {
      const v = new Float32Array(r.vec.buffer, r.vec.byteOffset, r.vec.byteLength / 4);
      let score = 0;
      for (let i = 0; i < v.length; i++) score += (v[i] ?? 0) * (q[i] ?? 0);

      const key = `${r.account}:${r.pid}`;
      const was = best.get(key);
      if (!was || score > was.score) {
        best.set(key, { account: r.account, pid: r.pid, seq: r.seq, text: r.text, score });
      }
    }
    return [...best.values()].toSorted((a, b) => b.score - a.score).slice(0, input.limit);
  },
});

export const vectorCoverage = operation({
  label: "store.chunks.coverage",
  depends: { db: store },
  run: ({ db }) =>
    z
      .pipe(
        z.object({ mails: z.number(), vectors: z.number() }),
        z.transform((c) => ({ mails: c.mails, indexed: c.vectors })),
      )
      .parse(
        db
          .query(
            `select (select count(distinct account || ':' || pid) from messages) mails,
               (select count(distinct account || ':' || pid) from chunks where vec is not null) vectors`,
          )
          .get(),
      ),
});

export const fusion = tag<{
  readonly k: number;
  readonly floor: number;
  readonly spread: number;
  readonly near: number;
  readonly weights: { readonly words: number; readonly found: number; readonly meant: number };
}>({
  label: "store.fusion",
  default: {
    k: 60,
    floor: 0.845,
    spread: 0.03,
    near: 40,
    weights: { words: 1, found: 0.5, meant: 1.5 },
  },
});

export const rankSearch = operation({
  label: "store.search.rank",
  input: z.object({
    box: z.string(),
    q: z.string(),
    vec: z.nullable(z.instanceof(Float32Array)),
    limit: z.number(),
  }),
  depends: { db: store, matchOf, searchKey, nearestChunks, rowsOf, fusion },
  run: (deps, { input }): Row[] => {
    const db = deps.db;
    const match = deps.matchOf.run({ input: input.q });
    const q = deps.searchKey.run({ input: input.q });
    const keyed = z.array(z.object({ account: z.string(), pid: z.string() }));
    const words = match
      ? keyed.parse(
          db
            .query(
              `select account, pid from search where search match $match order by rank limit 200`,
            )
            .all({ $match: match }),
        )
      : [];
    const found = keyed.parse(
      db
        .query(
          `select h.account, h.pid from hits h join messages m on m.account = h.account and m.pid = h.pid
           where h.q = $q group by h.account, h.pid order by max(m.date) desc`,
        )
        .all({ $q: q }),
    );
    const near = input.vec
      ? deps.nearestChunks.run({ input: { vec: input.vec, limit: deps.fusion.near } })
      : [];
    const top = near[0]?.score ?? 0;
    const meant = near.filter(
      (n) => n.score >= deps.fusion.floor && n.score >= top - deps.fusion.spread,
    );

    const scores = new Map<string, { account: string; pid: string; score: number }>();
    const weights = deps.fusion.weights;
    const lists = [
      { list: words, weight: weights.words },
      { list: found, weight: weights.found },
      { list: meant, weight: weights.meant },
    ];
    for (const { list, weight } of lists) {
      list.forEach((r, rank) => {
        const key = `${r.account}:${r.pid}`;
        const was = scores.get(key) ?? { account: r.account, pid: r.pid, score: 0 };
        scores.set(key, { ...was, score: was.score + weight / (deps.fusion.k + rank) });
      });
    }

    const one = db.query("select * from messages where account = $account and pid = $pid limit 1");
    const rows = [...scores.values()]
      .toSorted((a, b) => b.score - a.score)
      .slice(0, input.limit)
      .flatMap((r) => {
        const m = one.get({ $account: r.account, $pid: r.pid });
        return m ? [m] : [];
      });
    return deps.rowsOf.run({ input: { box: input.box, found: z.array(messageRow).parse(rows) } });
  },
});

export const messagesByKeys = operation({
  label: "store.messages.keys",
  input: z.object({ keys: z.array(z.object({ account: z.string(), pid: z.string() })) }),
  depends: { db: store, rowsOf },
  run: ({ db, rowsOf }, { input }): Row[] => {
    const one = db.query("select * from messages where account = $account and pid = $pid limit 1");
    const found = input.keys.flatMap((k) => {
      const m = one.get({ $account: k.account, $pid: k.pid });
      return m ? [m] : [];
    });
    return rowsOf.run({ input: { box: "", found: z.array(messageRow).parse(found) } });
  },
});

const firstDepth = tag<number>({ label: "store.firstDepth", default: 200 });

const pageRow = z.object({
  box: z.string(),
  depth: z.number(),
  state: z.enum(["idle", "fetching", "end"]),
});

export type PageRow = z.infer<typeof pageRow>;

export const depthOf = operation({
  label: "store.depth",
  input: z.string(),
  depends: { db: store, firstDepth },
  run: ({ db, firstDepth }, { input }) => {
    const found = z
      .nullable(z.object({ depth: z.number() }))
      .parse(db.query("select depth from pages where box = $box").get({ $box: input }));
    return found?.depth ?? firstDepth;
  },
});

export const setDepth = operation({
  label: "store.depth.set",
  input: z.object({ box: z.string(), depth: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query(
      "insert into pages values ($box, $depth) on conflict (box) do update set depth = $depth",
    ).run({ $box: input.box, $depth: input.depth });
    return input.depth;
  },
});

export const placesIn = operation({
  label: "store.boxPlaces",
  input: z.string(),
  depends: { db: store, boxOf, listAccounts },
  run: ({ db, boxOf, listAccounts }, { input }) => {
    const { account, folder } = boxOf.run({ input });
    const ids = listAccounts
      .run()
      .map((a) => a.id)
      .filter((id) => account === null || id === account);
    const held = db.query(
      "select count(*) as count, min(date) as oldest from messages where account = $account and folder = $folder",
    );
    const state = db.query("select older from boxes where account = $account and folder = $folder");
    return ids.map((id) => {
      const key = { $account: id, $folder: folder };
      const got = z
        .object({ count: z.number(), oldest: z.nullable(z.number()) })
        .parse(held.get(key));
      const older = z.nullable(z.object({ older: z.string() })).parse(state.get(key));
      return {
        account: id,
        folder,
        count: got.count,
        oldest: got.oldest ?? 0,
        older: older?.older ?? "",
      };
    });
  },
});

export const markOlder = operation({
  label: "store.older",
  input: z.object({
    account: z.string(),
    folder: z.string(),
    state: z.enum(["", "fetching", "end"]),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query(
      `insert into boxes (account, folder, older) values ($account, $folder, $state)
       on conflict (account, folder) do update set older = $state`,
    ).run({ $account: input.account, $folder: input.folder, $state: input.state });
    return input.state;
  },
});

export const loadPages = operation({
  label: "store.pages.load",
  input: z.object({ box: z.string() }),
  depends: { depthOf, placesIn },
  run: ({ depthOf, placesIn }, { input }): PageRow[] => {
    if (input.box.startsWith("search:")) return [];

    const depth = depthOf.run({ input: input.box });
    const places = placesIn.run({ input: input.box });
    const state = places.some((p) => p.older === "fetching")
      ? ("fetching" as const)
      : places.length > 0 && places.every((p) => p.older === "end")
        ? ("end" as const)
        : ("idle" as const);
    return [{ box: input.box, depth, state }];
  },
});
