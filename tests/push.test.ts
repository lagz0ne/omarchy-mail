import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import { pushLogins, pushNews, type PushLogin } from "@/mail/push.server";
import { quickSync, runJob } from "@/mail/sync.server";
import { throttle } from "@/mail/throttle.server";

import { boot, until } from "./support/mail-world";

const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const made = async (options: Parameters<typeof boot>[0] = {}) => {
  const w = await boot(options);
  closers.push(w.close);

  const accounts = w.tab.resolve(mail.board.accounts.where({}));
  accounts.watch(() => undefined);
  const queue = w.server.resolve(throttle);
  const idle = () => queue.jobs().pending.length + queue.jobs().running.length === 0;
  return { ...w, accounts, queue, idle };
};

test("push: one IDLE connection per IMAP inbox; news syncs it quietly; a dropped one comes back", async () => {
  const watched: { login: PushLogin; news: () => void; drop: () => void; closed: boolean }[] = [];
  const w = await made({
    push: async (login, news) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      const one = { login, news, drop: () => resolve(), closed: false };
      watched.push(one);
      return {
        closed: promise,
        close: async () => {
          one.closed = true;
          resolve();
        },
      };
    },
  });

  await w.signIn("google");
  await w.signIn("microsoft");
  await until(() => watched.length === 1);
  const [first] = watched;
  expect(first?.login).toMatchObject({ host: "outlook.office365.com", access: "m-at" });
  const outlook = first?.login.account ?? "";

  await until(w.idle);
  const lists = () => w.world.imap.filter((line) => line.startsWith("list")).length;
  const before = lists();
  first?.news();
  await until(() => lists() > before);

  expect(w.server.run(pushNews, { input: { account: "nobody" } })).toBe("gone");
  const have = await w.server.run(pushLogins, { input: { have: [outlook, "old"] } });
  expect(have).toEqual({ gone: ["old"], fresh: [] });

  first?.drop();
  await until(() => watched.length === 2);

  expect(await w.tab.run(mail.api["account.remove"], { input: { id: outlook } })).toEqual({
    kind: "removed",
  });
  await until(() => watched[1]?.closed === true);
  expect(watched).toHaveLength(2);
});

test("quick: Gmail is asked again only while the queue is idle and Gmail is not pausing us", async () => {
  const w = await made();
  expect(w.server.run(quickSync)).toBe("none");

  await w.signIn("google");
  await until(() => w.accounts.get()[0]?.syncedAt !== 0 && w.idle());
  expect(w.server.run(quickSync)).toBe("queued");
  expect(w.server.run(quickSync)).toBe("busy");
  await until(w.idle);

  w.queue.pause("gmail.googleapis.com", 60_000);
  expect(w.server.run(quickSync)).toBe("paused");
});

test("quick: a Gmail inbox with nothing new answers same, and the sync light stays off", async () => {
  const w = await made();
  const syncing = w.tab.resolve(mail.board.syncing);
  syncing.watch(() => undefined);
  await w.signIn("google");
  await until(() => w.accounts.get()[0]?.syncedAt !== 0 && w.idle());
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(w.idle);

  const account = w.accounts.get()[0]?.id ?? "";
  const job = { key: `inbox:${account}`, family: "google", priority: 1.5 };
  const out = await w.server.run(runJob, {
    input: { ...job, task: { kind: "inbox", account } },
  });
  expect(out).toBe("same");
  expect(syncing.get().busy).toBe(false);
});
