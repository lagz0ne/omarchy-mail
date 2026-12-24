import { writeFileSync } from "node:fs";

import { type Rows, sqliteWorld, walk } from "@tinkered/cli/walk";
import { createScope } from "@tinkered/core";
import * as fc from "fast-check";
import { afterAll, expect, test } from "vite-plus/test";

import { keepEvents, loadCalendarStates, loadEvents, noteCalendar } from "@/mail/calendar.server";
import * as store from "@/mail/store.server";

const server = await createScope({ capsules: [store.store({ file: ":memory:" })] }).ready;
afterAll(() => server.close());
const db = server.resolve(store.store);

const mailOf = (pid: string, date: number) => ({
  pid,
  thread: "t1",
  fromName: "Cy",
  fromAddr: "cy@x.org",
  subject: "Bread & milk",
  snippet: "milk",
  date,
  unread: date > 1,
  starred: date > 1,
  attach: false,
  rcpt: "ann@x.org",
});
const words = fc.constantFrom("Bread & milk", "Hóa đơn 1", "O'Brien 100%_");
const account = fc.constantFrom("acct-a", "acct-b");
const folder = fc.constantFrom("INBOX", "news");
const pid = fc.constantFrom("m1", "m2");
const box = fc.oneof(
  account,
  fc.tuple(account, folder).map(([a, f]) => `${a}~${f}`),
  fc.constant("all"),
);

const kept = ["raws", "hits", "chunks", "folders", "boxes", "searches", "sends", "prefs", "events", "calendar_states"];
const parts = (rows: Rows) => [
  ...(rows.accounts ?? []).map(({ id }) => `account ${id}`),
  ...(rows.messages ?? []).map((m) => `mail ${m.account} ${m.folder} ${m.unread}${m.starred}`),
  ...[...kept, "trusted", "pages"].flatMap((table) => {
    const of = [...new Set((rows[table] ?? []).map((row) => row.account ?? ""))].toSorted();
    return of.length ? [`${table} of ${of.join()}`] : [];
  }),
];

/** The walk starts with one account that has a mail or two. */
await server.run(store.saveAccount, {
  input: { id: "acct-a", provider: "google", email: "ann@x.org", name: "Ann" },
});
await server.run(store.applySync, {
  input: {
    account: "acct-a",
    folder: "INBOX",
    full: true,
    rows: [mailOf("m1", 1), mailOf("m2", 2)],
    removed: [],
  },
});

const found = await walk({
  world: sqliteWorld(
    { rows: (sql) => db.query<Record<string, unknown>, []>(sql).all(), exec: (sql) => db.exec(sql) },
    {
      shared: ["prefs", "trusted", "sends", "icons", "routes", "recipes", "pages"],
      alike: {
        messages: ["folder", "pid"],
        folders: ["id"],
        boxes: ["folder"],
        raws: ["pid"],
        hits: ["q", "pid"],
        searches: ["q"],
        chunks: ["pid"],
        events: ["id"],
        fired: ["pid"],
      },
    },
  ),
  people: { me: server },
  operations: [store, { keepEvents, loadCalendarStates, loadEvents, noteCalendar }],
  leave: {
    "store.addresses": "It reads a text, not the store.",
    "store.fold": "It reads a text, not the store.",
    "store.alias": "It reads a text, not the store.",
    "store.searchKey": "It reads a text, not the store.",
    "store.box": "It reads a text, not the store.",
  },
  values: {
    account,
    folder,
    pid,
    box,
    vec: fc.constantFrom([1, 0], [0, 1], [0.6, 0.8]).map((each) => new Float32Array(each)),
    "store.depth": box,
    "store.boxPlaces": box,
    "store.account.save.id": account,
    "store.account.drop.id": account,
    "store.account.synced.id": account,
    "store.act.from": folder,
    "store.folders.counts.counts.id": folder,
    "store.folders.save.folders": fc
      .uniqueArray(folder)
      .map((all) => all.map((id) => ({ id, name: id, kind: id === "INBOX" ? "inbox" : "label" }))),
    email: fc.constantFrom("ann@x.org", "bo@y.org"),
    thread: fc.constant("t1"),
    date: fc.integer({ min: 1, max: 9 }),
    at: fc.integer({ min: 1, max: 9 }),
    since: fc.constant(0),
    floor: fc.constant(undefined),
    limit: fc.integer({ min: 1, max: 5 }),
    mime: fc.constant(new Uint8Array([104, 105])),
    subject: words,
    text: words,
    q: fc.constantFrom("milk", "hoa"),
    prefix: fc.constant(""),
    domain: fc.constantFrom("x.org", "y.org"),
    key: fc.constantFrom("k1", "k2"),
    seq: fc.constantFrom(0, 1),
    "calendar.keep.events.id": fc.constantFrom("e1", "e2"),
    start: fc.integer({ min: 1, max: 9 }),
    end: fc.integer({ min: 1, max: 9 }),
  },
  parts,
  /** With no account in the input, the answer is about everyone. */
  everyone: ({ op, input }) =>
    op === "store.search.rank" || !(JSON.stringify(input) ?? "").includes("acct-"),
  states: Number(process.env.STATES ?? 30),
  beside: Number(process.env.BESIDE ?? 500),
});

test("each call of the store keeps every rule", () => {
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(found, null, 1));
  expect(found.broken).toEqual([]);
});
