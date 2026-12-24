import { writeFileSync } from "node:fs";

import { callsOf, coverBy, explore, sqliteWorld, twinsOf, weigh } from "@tinkered/cli/model";
import type { Explore, Rows, Weigh } from "@tinkered/cli/model";
import { createScope } from "@tinkered/core";
import * as fc from "fast-check";
import { afterAll, expect, test } from "vite-plus/test";

import { keepEvents, loadCalendarStates, loadEvents, noteCalendar } from "@/mail/calendar.server";
import * as all from "@/mail/store.server";

// Property tests at the store: random calls of every operation of `store.server.ts`, made from their
// own input schemas. No rule of the app is written here. Three hold for any app: no raw error, a
// "no" writes nothing, and the law of the twin (another account beside mine changes nothing).

type Op = { label: string; input?: unknown; depends?: object };
const server = (await createScope({ capsules: [all.store({ file: ":memory:" })] })
  .ready) as unknown as {
  resolve: (one: unknown) => {
    query: (sql: string) => { all: () => Record<string, unknown>[] };
    exec: (sql: string) => void;
  };
  run: (op: unknown, at: { input: unknown }) => unknown;
  close: () => Promise<void>;
};
afterAll(() => server.close());
const db = server.resolve(all.store);
const world = sqliteWorld({ rows: (sql) => db.query(sql).all(), exec: (sql) => db.exec(sql) });

/** Every operation of the file that takes an input and is not only about text. */
const leave = ["store.addresses", "store.fold", "store.alias", "store.searchKey", "store.box"];
const ops = new Map(
  Object.values({ ...all, keepEvents, loadCalendarStates, loadEvents, noteCalendar } as Record<
    string,
    unknown
  >)
    .filter(
      (each): each is Op =>
        typeof Object(each).run === "function" && Object(each).input !== undefined,
    )
    .filter(({ label }) => !leave.includes(label))
    .map((op) => [op.label, op]),
);

const account = fc.constantFrom("acct-a", "acct-b");
const folder = fc.constantFrom("INBOX", "news");
const pid = fc.constantFrom("m1", "m2");
const words = fc.constantFrom("Bread & milk", "Hóa đơn 1", "O'Brien 100%_");
const vec = fc.constantFrom([1, 0], [0, 1], [0.6, 0.8]).map((each) => new Float32Array(each));
const box = fc.oneof(
  account,
  fc.tuple(account, folder).map(([a, f]) => `${a}~${f}`),
  fc.constant("all"),
);
const calls = callsOf(
  { contracts: Object.fromEntries(ops) } as never,
  {
    account,
    folder,
    pid,
    box,
    vec,
    "store.depth": box,
    "store.boxPlaces": box,
    "store.window.filter.account": account,
    "store.overview.filter.account": account,
    "store.account.save.id": account,
    "store.account.drop.id": account,
    "store.account.synced.id": account,
    "store.act.from": folder,
    "store.folders.save.folders.id": folder,
    "store.folders.counts.counts.id": folder,
    email: fc.constantFrom("ann@x.org", "bo@y.org"),
    "store.folders.save.folders": fc
      .uniqueArray(folder)
      .map((all) => all.map((id) => ({ id, name: id, kind: id === "INBOX" ? "inbox" : "label" }))),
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
  } as never,
);

/** What each call says it is about: with no account named, its answer is about everyone. */
const everyone = ({ op, input }: Explore.Act) =>
  op === "store.search.rank" || !(JSON.stringify(input) ?? "").includes("acct-");
const send = async ({ op, input }: Explore.Act) => {
  try {
    const said = await server.run(ops.get(op), { input });
    return said === undefined ? null : JSON.parse(JSON.stringify(said));
  } catch (error) {
    return { kind: "threw", reason: String(Object(Object(error).cause ?? error).message) };
  }
};
const parts = (rows: Rows) => [
  ...rows.accounts!.map(({ id }) => `account ${id}`),
  ...rows.messages!.map((m) => `mail ${m.account} ${m.folder} ${m.unread}${m.starred}`),
  ...[
    "raws",
    "hits",
    "chunks",
    "folders",
    "boxes",
    "searches",
    "sends",
    "prefs",
    "trusted",
    "pages",
  ].flatMap((t) =>
    (rows[t] ?? []).length
      ? [`${t} of ${[...new Set(rows[t]!.map((r) => r.account ?? ""))].toSorted().join()}`]
      : [],
  ),
];
const apart = {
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
};
const faults = (globalThis as { __tinker?: Weigh.Faults }).__tinker;

test("any call of the store keeps the three laws", { timeout: 3_600_000 }, async () => {
  const steps: (Explore.Step & { reached: ReadonlySet<number> })[] = [];
  let reached = new Set<number>();
  faults?.tap(reached);
  const t0 = performance.now();
  // The walk starts with one account that has a little of everything.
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
  const first: [string, object][] = [
    ["store.account.save", { id: "acct-a", provider: "google", email: "ann@x.org", name: "Ann" }],
    [
      "store.folders.save",
      {
        account: "acct-a",
        folders: [
          { id: "INBOX", name: "Inbox", kind: "inbox" },
          { id: "news", name: "News", kind: "label" },
        ],
      },
    ],
    [
      "store.apply",
      {
        account: "acct-a",
        folder: "INBOX",
        full: true,
        rows: [mailOf("m1", 1), mailOf("m2", 2)],
        removed: [],
      },
    ],
    ["store.box.touch", { account: "acct-a", folder: "INBOX", at: 3, what: "viewed" }],
    ["store.raw.keep", { account: "acct-a", pid: "m1", mime: new Uint8Array([104, 105]) }],
    ["store.body.index", { account: "acct-a", pid: "m1", text: "milk today" }],
    ["store.chunks.keep", { account: "acct-a", pid: "m1", text: "milk today" }],
    [
      "store.chunks.vectors",
      { rows: [{ account: "acct-a", pid: "m1", seq: 0, vec: new Float32Array([1, 0]) }] },
    ],
    ["store.hits.keep", { account: "acct-a", q: "milk", rows: [mailOf("m2", 2)], at: 4 }],
    [
      "calendar.keep",
      {
        account: "acct-a",
        events: [
          {
            id: "e1",
            calendar: "c",
            calendarName: "C",
            color: "",
            uid: "u1",
            title: "Tea",
            start: 1,
            end: 2,
            allDay: false,
            location: "",
            call: "",
            answer: "",
            organizer: "",
            repeats: false,
            mine: true,
          },
        ],
      },
    ],
    ["calendar.note", { account: "acct-a", state: "ok", error: "", at: 4 }],
    ["store.search.note", { account: "acct-a", q: "milk", state: "done", found: 1, at: 4 }],
  ];
  for (const [op, input] of first) {
    const said = await send({ op, input, by: "me" });
    expect(Object(said).kind, JSON.stringify([op, said])).not.toBe("threw");
  }
  steps.length = 0;
  const found = await explore({
    world,
    calls,
    people: ["me"],
    send,
    parts,
    states: Number(process.env.STATES ?? 60),
    tries: Number(process.env.TRIES ?? 3),
    steps: (step) => {
      steps.push({ ...step, reached });
      faults?.tap((reached = new Set()));
    },
  });
  const t1 = performance.now();
  const others = coverBy(found.states, ({ parts }) => parts).map(({ shot }) => shot);
  const law = twinsOf({ world, send, everyone, ...apart });
  const noise = { columns: new Set<string>(), fields: new Set<string>() };
  const broken = new Map<string, string>();
  let now = await world.read();
  faults?.tap(undefined);
  for (const [nth, { state, act, said, after }] of steps.entries()) {
    if (nth % Number(process.env.EACH ?? 7)) continue;
    const told = await law(
      { from: state.shot, act, said, to: after },
      others[nth % others.length]!,
      now,
      noise,
    );
    now = told.now;
    for (const { rule, what } of told.found)
      if (!broken.has(rule)) broken.set(rule, `${what}\n${JSON.stringify(act.input)}`);
  }
  const say = [
    `${found.counts.calls} calls, ${found.states.length} states, ${Math.round(t1 - t0)} ms; twins ${Math.round(performance.now() - t1)} ms`,
    `no row ever: ${found.empty.join()}`,
    ...found.never.map(({ op, said }) =>
      `never changes: ${op} ${JSON.stringify(said)}`.slice(0, 200),
    ),
    ...found.broken.map(
      ({ rule, what, path }) =>
        `# ${rule}\n  ${what}\n  ${path.map((a) => `${a.op} ${JSON.stringify(a.input)}`).join("\n  ")}`,
    ),
    ...[...broken].map(([rule, what]) => `# ${rule}\n  ${what}`),
  ];
  if (process.env.OUT) writeFileSync(process.env.OUT, say.join("\n"));

  if (faults && process.env.WEIGH) {
    const ids = [-5, -6, -7, ...(JSON.parse(process.env.WEIGH) as number[])];
    const out: Weigh.Result[] = [];
    await weigh(
      {
        world,
        send,
        faults,
        steps,
        free: async () => undefined,
        twins: law,
        others,
        most: Number(process.env.MOST ?? 40),
      },
      ids,
      (one) => out.push(one),
    );
    writeFileSync(`${process.env.OUT}.json`, JSON.stringify(out));
  }
  expect([...found.broken.map(({ rule }) => rule), ...broken.keys()]).toEqual([]);
});
