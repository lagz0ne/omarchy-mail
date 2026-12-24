import { appendFileSync } from "node:fs";

import * as fc from "fast-check";
import { expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import { store } from "@/mail/store.server";

import { boot } from "../tests/support/mail-world";

// Model-based test of the mail sync. A small Gmail keeps real state here: labels, a history. Random
// runs of what a person does, what another device does, and the order in which the network answers.
// Two rules at the end, when all is quiet:
// 1. the app's inbox is Gmail's inbox;
// 2. what the person did last to a mail is what Gmail has, unless another device changed it later.

type Mail = { labels: Set<string>; date: number };
type Wire = { what: string; go: (fail?: boolean) => void };

const fields = { unread: "UNREAD", starred: "STARRED", inbox: "INBOX" } as const;
type Field = keyof typeof fields;

/** Gmail, as far as the app asks: https://developers.google.com/workspace/gmail/api/guides/sync */
function gmailBox() {
  const mails = new Map<string, Mail>();
  const history: { id: number; pid: string; gone: boolean }[] = [];
  let at = 100;
  const note = (pid: string, gone = false) => history.push({ id: ++at, pid, gone });
  const change = (pid: string, add: string[], remove: string[]) => {
    const found = mails.get(pid);
    if (!found) return;
    const was = [...found.labels].toSorted().join();
    for (const label of add) found.labels.add(label);
    for (const label of remove) found.labels.delete(label);
    // Gmail takes a mail out of the inbox when it goes to the trash or to spam.
    if (add.includes("TRASH") || add.includes("SPAM")) found.labels.delete("INBOX");
    if ([...found.labels].toSorted().join() !== was) note(pid);
  };
  const has = (label: string) =>
    [...mails]
      .filter(([, { labels }]) => labels.has(label))
      .toSorted(([, a], [, b]) => b.date - a.date);

  const answer = (method: string, url: URL, body: string): Response => {
    const path = url.pathname.replace("/gmail/v1/users/me", "");
    if (path === "/profile") return Response.json({ historyId: String(at) });
    if (path === "/history") {
      const from = Number(url.searchParams.get("startHistoryId"));
      const news = history.filter(({ id }) => id > from);
      return Response.json({
        historyId: String(at),
        history: news.map(({ pid, gone }) =>
          gone
            ? { messages: [{ id: pid }], messagesDeleted: [{ message: { id: pid } }] }
            : { messages: [{ id: pid }] },
        ),
      });
    }
    if (method === "POST" && path === "/messages/batchModify") {
      const { ids, addLabelIds, removeLabelIds } = JSON.parse(body);
      for (const id of ids) change(id, addLabelIds ?? [], removeLabelIds ?? []);
      return new Response(null, { status: 204 });
    }
    if (path === "/messages") {
      return Response.json({
        messages: has(url.searchParams.get("labelIds") ?? "INBOX").map(([id]) => ({ id })),
      });
    }
    if (path === "/labels") {
      return Response.json({
        labels: ["INBOX", "SENT", "TRASH", "SPAM", "STARRED"].map((id) => ({
          id,
          name: id,
          type: "system",
        })),
      });
    }
    const [, kind, id] = path.split("/");
    if (kind === "labels")
      return Response.json({ id, messagesTotal: has(id!).length, messagesUnread: 0 });
    const found = mails.get(id!);
    if (!found) return Response.json({}, { status: 404 });
    if (url.searchParams.get("format") === "raw") {
      return Response.json({
        raw: Buffer.from(`From: a@x.org\r\nSubject: ${id}\r\n\r\nhi`).toString("base64url"),
      });
    }
    return Response.json({
      id,
      threadId: `t-${id}`,
      labelIds: [...found.labels],
      snippet: "",
      internalDate: String(found.date),
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "From", value: "a@x.org" },
          { name: "Subject", value: id },
        ],
      },
    });
  };
  return {
    mails,
    answer,
    change,
    come: (pid: string) => {
      mails.set(pid, {
        labels: new Set(["INBOX", "UNREAD"]),
        date: 1_700_000_000_000 + mails.size * 1000,
      });
      note(pid);
    },
    drop: (pid: string) => {
      if (mails.delete(pid)) note(pid, true);
    },
  };
}

const turns = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

const names = ["m1", "m2"];
type Step =
  | {
      who: "me";
      do: "read" | "unread" | "star" | "unstar" | "archive" | "trash" | "sync" | "pull";
      on: string;
    }
  | { who: "other"; do: "read" | "unread" | "star" | "archive" | "delete" | "new"; on: string }
  /** The network brings one message, or loses it (`fail`): the app gets a 503. */
  | { who: "net"; nth: number; fail: boolean };

const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      who: fc.constant("me" as const),
      do: fc.constantFrom(
        ...((process.env.ACTS ?? "read,unread,star,unstar,archive,trash,sync,pull").split(
          ",",
        ) as "read"[]),
      ),
      on: fc.constantFrom(...names),
    }),
  },
  {
    weight: Number(process.env.OTHER ?? 2),
    arbitrary: fc.record({
      who: fc.constant("other" as const),
      do: fc.constantFrom("read", "unread", "star", "archive", "delete", "new"),
      on: fc.constantFrom(...names),
    }),
  },
  {
    weight: 6,
    arbitrary: fc.record({
      who: fc.constant("net" as const),
      nth: fc.nat({ max: Number(process.env.REORDER ?? 3) }),
      fail: process.env.FAILS
        ? fc.oneof(
            { weight: 4, arbitrary: fc.constant(false) },
            { weight: 1, arbitrary: fc.constant(true) },
          )
        : fc.constant(false),
    }),
  },
) as fc.Arbitrary<Step>;

const means: Record<string, [Field, boolean]> = {
  read: ["unread", false],
  unread: ["unread", true],
  star: ["starred", true],
  unstar: ["starred", false],
  archive: ["inbox", false],
  trash: ["inbox", false],
};

async function play(steps: Step[]) {
  const box = gmailBox();
  for (const pid of names) box.come(pid);
  const wire: Wire[] = [];
  let gated = false;
  const hold = (what: string) =>
    gated
      ? new Promise<boolean>((go) => wire.push({ what, go: (fail = false) => go(fail) }))
      : Promise.resolve(false);
  const app = await boot({
    embed: "off",
    limits: { timeout: 60_000, rules: { google: { concurrent: 4, perSecond: 100_000 } } },
    wrap: (http) => async (request) => {
      const url = new URL(request.url);
      if (url.host !== "gmail.googleapis.com") return http(request);
      const body = await request.text();
      const what = `${request.method} ${url.pathname.split("/me/")[1]}${url.search.slice(0, 40)} ${body.slice(0, 90)}`;
      const down = () => new Response("{}", { status: 503 });
      return hold(`ask ${what}`).then(async (lost) => {
        if (lost) return down();
        const said = box.answer(request.method, url, body);
        return (await hold(`answer ${what}`)) ? down() : said;
      });
    },
  });
  const log: string[] = [];
  try {
    await app.signIn("google");
    const { server, tab } = app;
    const db = server.resolve(store);
    const local = () =>
      db
        .query("select pid, unread, starred from messages where folder = 'INBOX' order by pid")
        .all() as { pid: string; unread: number; starred: number }[];
    /** Lets the network bring everything, until all that was asked has its answer and nothing is left. */
    const drain = async (asked: Promise<unknown>[] = []) => {
      let busy = true;
      void Promise.allSettled(asked).then(() => (busy = false));
      const until = Date.now() + 5000;
      for (let quiet = 0; busy || quiet < 3;) {
        await turns();
        if (Date.now() > until) throw new Error("the app does not come to rest");
        const next = wire.shift();
        if (next) next.go();
        // A retry waits on a real clock, one to four ms here.
        else if (process.env.FAILS) await new Promise((r) => setTimeout(r, 5));
        quiet = next ? 0 : quiet + 1;
      }
    };
    const sync = () => tab.run(mail.api["mail.sync"], { input: {} });
    await drain([sync()]);
    expect(local().map(({ pid }) => pid)).toEqual(names);
    const account = (db.query("select id from accounts").get() as { id: string }).id;
    gated = true;

    /** The last word on each field of each mail, and who had it. */
    const last = new Map<string, { value: boolean; by: "me" | "other" }>();
    const asked: Promise<unknown>[] = [];
    const flips: string[] = [];
    const seen = () => {
      const rows = local();
      for (const [key, { value, by }] of last) {
        const [pid, field] = key.split(".") as [string, Field];
        const row = rows.find((each) => each.pid === pid);
        const is = field === "inbox" ? row !== undefined : row && Boolean(row[field]);
        if (by === "me" && field === "unread" && is !== undefined && is !== value)
          flips.push(`${key} is ${is}, I set ${value}`);
      }
    };
    for (const one of steps) {
      if (one.who === "net") {
        const [next] = wire.splice(one.nth % Math.max(1, wire.length), 1);
        if (!next) continue;
        log.push(`net: ${one.fail ? "LOSES " : ""}${next.what}`);
        next.go(one.fail);
      } else if (one.who === "other") {
        const pid = one.do === "new" ? `n${box.mails.size}` : one.on;
        if (one.do !== "new" && !box.mails.has(pid)) continue;
        log.push(`other: ${one.do} ${pid}`);
        if (one.do === "new") box.come(pid);
        else if (one.do === "delete") {
          box.drop(pid);
          for (const field of Object.keys(fields))
            last.set(`${pid}.${field}`, { value: false, by: "other" });
        } else {
          const [field, value] = means[one.do]!;
          box.change(pid, value ? [fields[field]] : [], value ? [] : [fields[field]]);
          last.set(`${pid}.${field}`, { value, by: "other" });
        }
      } else {
        const id = `${account}:${one.on}`;
        if (one.do === "sync" || one.do === "pull") {
          log.push(`me: ${one.do}`);
          asked.push(
            one.do === "sync"
              ? sync()
              : tab.run(mail.api["mail.pull"], { input: { box: account } }),
          );
        } else if (one.do === "read" || one.do === "unread") {
          if (!local().some(({ pid }) => pid === one.on)) continue;
          log.push(`me: ${one.do} ${one.on}`);
          const [field, value] = means[one.do]!;
          last.set(`${one.on}.${field}`, { value, by: "me" });
          asked.push(tab.run(mail.api["mail.mark"], { input: { id, unread: value } }));
        } else {
          if (!local().some(({ pid }) => pid === one.on)) continue;
          log.push(`me: ${one.do} ${one.on}`);
          const [field, value] = means[one.do]!;
          last.set(`${one.on}.${field}`, { value, by: "me" });
          asked.push(
            tab.run(mail.api["mail.act"], { input: { id, box: account, action: one.do } }),
          );
        }
      }
      await turns();
      if (one.who === "net") seen();
    }
    await drain(asked);
    await drain([sync()]);

    const theirs = [...box.mails]
      .filter(([, { labels }]) => labels.has("INBOX"))
      .map(([pid, { labels }]) => ({
        pid,
        unread: Number(labels.has("UNREAD")),
        starred: Number(labels.has("STARRED")),
      }))
      .toSorted((a, b) => (a.pid < b.pid ? -1 : 1));
    const lost = [...last].flatMap(([key, { value, by }]) => {
      const [pid, field] = key.split(".") as [string, Field];
      const is = box.mails.get(pid)?.labels.has(fields[field]) ?? false;
      return by === "me" && box.mails.has(pid) && is !== value
        ? [`${key} is ${is}, I set ${value} last`]
        : [];
    });
    return { log, ours: local(), theirs, lost, flips };
  } finally {
    gated = false;
    for (const each of wire) each.go();
    await app.close();
  }
}

const say = (text: string) => appendFileSync(process.env.OUT ?? "/tmp/sync.out", `${text}\n`);
const kinds: Record<string, (end: Awaited<ReturnType<typeof play>>) => string | undefined> = {
  inbox: ({ ours, theirs }) =>
    JSON.stringify(ours) === JSON.stringify(theirs)
      ? undefined
      : `ours ${JSON.stringify(ours)}, Gmail's ${JSON.stringify(theirs)}`,
  lost: ({ lost }) => lost[0],
  flips: ({ flips }) => flips[0],
};

for (const kind of (process.env.KINDS ?? "inbox,lost").split(",")) {
  test(`sync: ${kind}`, async () => {
    const t = performance.now();
    const runs = Number(process.env.RUNS ?? 200);
    let worst: Step[] | undefined;
    let plays = 0;
    await fc
      .assert(
        fc.property(fc.array(step, { maxLength: 14, size: "max" }), async (steps) => {
          plays++;
          const wrong = kinds[kind]!(await play(steps));
          if (!wrong) return;
          // Each smaller run that still fails comes later: the last one is the shortest.
          worst = steps;
          throw new Error(wrong);
        }),
        { numRuns: runs, seed: Number(process.env.SEED ?? 1) },
      )
      .catch((error: unknown) => {
        if (!worst) throw error;
      });
    say(
      `\n# ${kind}: ${worst ? "BROKEN" : "holds"} after ${plays} plays, ${Math.round(performance.now() - t)} ms`,
    );
    if (worst) {
      const end = await play(worst);
      say(`  ${kinds[kind]!(end)}\n  ${end.log.join("\n  ")}`);
    }
    expect(worst).toBe(undefined);
  }, 600_000);
}
