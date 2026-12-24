import { capsule, operation, tag } from "@tinkered/core";
import { ImapFlow } from "imapflow";
import { z } from "zod/mini";

import { accessToken } from "./auth.server";
import { imapHosts, imapProvider } from "./imapmail.server";
import { listAccounts } from "./store.server";
import { queueTask } from "./sync.server";

export type PushLogin = {
  readonly account: string;
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly access: string;
};

export type Watching = { readonly closed: Promise<unknown>; readonly close: () => Promise<void> };

export type WatchImap = (login: PushLogin, news: () => void) => Promise<Watching>;

const watcher = tag<WatchImap>({
  label: "push.watch",
  default: async (login, news) => {
    const client = new ImapFlow({
      host: login.host,
      port: login.port,
      secure: true,
      auth: { user: login.user, accessToken: login.access },
      logger: false,
      maxIdleTime: 5 * 60_000,
    });
    const closed = new Promise<void>((done) => client.once("close", () => done()));
    client.on("error", () => undefined);
    await client.connect();
    await client.mailboxOpen("INBOX", { readOnly: true });

    client.on("exists", news);
    client.on("expunge", news);
    client.on("flags", news);
    return { closed, close: async () => client.logout().catch(() => client.close()) };
  },
});

const imapPort = tag<number>({ label: "push.port", default: 993 });

const scanEvery = tag<number>({ label: "push.every", default: 60_000 });

const firstScan = tag<number>({ label: "push.first", default: 5_000 });

const pushOn = tag<boolean>({ label: "push.on", default: true });

export const pushLogins = operation({
  label: "push.logins",
  input: z.object({ have: z.array(z.string()) }),
  depends: { listAccounts, accessToken, hosts: imapHosts, port: imapPort },
  run: async ({ listAccounts, accessToken, hosts, port }, { input }) => {
    const imap = listAccounts.run().flatMap((a) => {
      const provider = imapProvider.safeParse(a.provider);
      return provider.success ? [{ ...a, provider: provider.data }] : [];
    });
    const missing = imap.filter((a) => !input.have.includes(a.id));

    const fresh = await Promise.all(
      missing.map(async (a) => {
        const access = await accessToken
          .run({ input: { account: a.id, provider: a.provider } })
          .catch(() => "");
        return { account: a.id, host: hosts[a.provider], port, user: a.email, access };
      }),
    );
    const ids = imap.map((a) => a.id);
    return {
      gone: input.have.filter((id) => !ids.includes(id)),
      fresh: fresh.filter((l) => l.access !== ""),
    };
  },
});

export const pushNews = operation({
  label: "push.news",
  input: z.object({ account: z.string() }),
  depends: { queueTask },
  run: ({ queueTask }, { input }) =>
    queueTask.run({
      input: { task: { kind: "inbox", account: input.account }, priority: "quiet" },
    }),
});

export const pusher = capsule({
  label: "pusher",
  config: { watch: watcher, every: scanEvery, first: firstScan, on: pushOn },
  hooks: {
    async start({ config, next, run, closing, defer }) {
      await next();
      if (!config.on) return;

      const meta = { role: "worker", explain: "Keeps one IDLE connection per IMAP inbox" } as const;
      const live = new Map<string, Watching>();
      defer(async () => {
        const open = [...live.values()];
        live.clear();
        await Promise.all(open.map((w) => w.close().catch(() => undefined)));
      });

      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = async () => {
        const have = [...live.keys()];
        const none = { gone: [], fresh: [] };
        const found = await run(pushLogins, { input: { have } }, meta).catch(() => none);

        for (const account of found.gone) {
          void live
            .get(account)
            ?.close()
            .catch(() => undefined);
          live.delete(account);
        }
        for (const login of found.fresh) {
          if (closing.aborted) break;
          const input = { account: login.account };
          const watching = await config
            .watch(login, () => void run(pushNews, { input }, meta).catch(() => undefined))
            .catch(() => null);
          if (!watching) continue;

          live.set(login.account, watching);
          void run(pushNews, { input }, meta).catch(() => undefined);
          void watching.closed.then(() => {
            if (live.get(login.account) === watching) live.delete(login.account);
          });
        }
        if (!closing.aborted) timer = setTimeout(() => void tick(), config.every);
      };
      closing.addEventListener("abort", () => clearTimeout(timer));
      timer = setTimeout(() => void tick(), config.first);
    },
  },
});
