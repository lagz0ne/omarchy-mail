import { Database } from "bun:sqlite";

import { capsule, operation, tag } from "@tinkered/core";
import { z } from "zod";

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
create table if not exists icons (
  domain text primary key, type text not null, bytes blob not null, at integer not null
);
create table if not exists boxes (
  account text not null, folder text not null, synced_at integer not null default 0,
  viewed_at integer not null default 0, primary key (account, folder)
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
  cursor: z.string().nullable(),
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
    return { kind: "removed" as const };
  },
});

export const noteSync = operation({
  label: "store.account.synced",
  input: z.object({
    id: z.string(),
    cursor: z.string().nullable(),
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
        db.query("delete from messages where account = $account and folder = $folder").run(box);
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

const searchMessages = operation({
  label: "store.search",
  input: z.object({ q: z.string(), limit: z.number() }),
  depends: { db: store, matchOf },
  run: ({ db, matchOf }, { input }): unknown[] => {
    const match = matchOf.run({ input: input.q });
    if (match === "") return [];

    return db
      .query(
        `select m.* from search s join messages m on m.account = s.account and m.pid = s.pid
         where search match $match group by m.account, m.pid order by m.date desc limit $limit`,
      )
      .all({ $match: match, $limit: input.limit });
  },
});

const filter = z.object({
  account: z.string().nullable(),
  folder: z.string().nullable(),
  since: z.number().optional(),
  until: z.number().optional(),
  from: z.string().optional(),
  unread: z.boolean().optional(),
  q: z.string().optional(),
});

export type MailFilter = z.input<typeof filter>;

const filterWhere = tag<string>({
  label: "store.filterWhere",
  default: `($anyAccount or m.account = $account) and ($anyFolder or m.folder = $folder)
    and m.date >= $since and m.date < $until
    and ($from = '' or lower(m.from_addr) like $from or lower(m.from_name) like $from)
    and ($unread = 0 or m.unread = 1)
    and ($match = '' or exists (select 1 from search s
      where s.account = m.account and s.pid = m.pid and search match $match))`,
});

const placeParams = operation({
  label: "store.placeParams",
  input: filter.pick({ account: true, folder: true }),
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
  depends: { matchOf, placeParams },
  run: ({ matchOf, placeParams }, { input }) => ({
    ...placeParams.run({ input }),
    $since: input.since ?? 0,
    $until: input.until ?? Number.MAX_SAFE_INTEGER,
    $from: input.from ? `%${input.from.toLowerCase()}%` : "",
    $unread: Number(input.unread ?? false),
    $match: input.q ? matchOf.run({ input: input.q }) || '""' : "",
  }),
});

export const windowMessages = operation({
  label: "store.window",
  input: z.object({ filter, limit: z.number().int().min(1).max(500) }),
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
  input: z.object({ filter, senders: z.number().int().min(1).max(200) }),
  depends: { db: store, filterParams, filterWhere },
  run: ({ db, filterParams, filterWhere }, { input }) => {
    const params = filterParams.run({ input: input.filter });

    const scoped = `with f as (select m.* from messages m where ${filterWhere}
      group by m.account, m.pid)`;
    const totals = z
      .object({ total: z.number(), unread: z.number().nullable() })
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
    order: z.enum(["-date"]).optional(),
    limit: z.number().int().min(1).max(500).optional(),
  }),
  depends: { db: store, searchMessages, rowsOf, boxOf },
  run: ({ db, searchMessages, rowsOf, boxOf }, { input }): Row[] => {
    const limit = input.limit ?? 100;
    const { account, folder } = boxOf.run({ input: input.box });
    const found = input.box.startsWith("search:")
      ? searchMessages.run({ input: { q: input.box.slice(7), limit } })
      : db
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
  shown: z.number().transform((n) => n === 1),
});

export const loadFolders = operation({
  label: "store.folders.load",
  input: z.object({ account: z.string().optional() }),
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
        `select unread, starred, from_addr, thread, folder, date from messages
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
            thread: z.string(),
            folder: z.string(),
            date: z.number(),
          })
          .parse(found);
  },
});

export const newerIn = operation({
  label: "store.newerIn",
  input: z.object({ account: z.string().nullable(), folder: z.string(), date: z.number() }),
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
  input: z.object({ domain: z.string().min(1), trust: z.boolean(), at: z.number() }),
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
  input: z.object({ key: z.string().min(1), value: z.string() }),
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
