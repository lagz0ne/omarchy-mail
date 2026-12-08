import { capsule, tag } from "@tinkered/core";
import { ImapFlow } from "imapflow";

export type ImapLogin = {
  readonly host: string;
  readonly user: string;
  readonly access: string;
  readonly signal?: AbortSignal;
};

export type ImapQuery =
  | { readonly kind: "raw"; readonly raw: string }
  | { readonly kind: "words"; readonly words: readonly string[] };

export type ImapSession = {
  readonly usable: () => boolean;
  readonly folders: () => Promise<unknown[]>;
  readonly status: (box: string) => Promise<unknown>;
  readonly list: (
    box: string,
    limit: number,
    skip: number,
  ) => Promise<{ readonly validity: string; readonly rows: unknown[] }>;
  readonly sources: (box: string, uids: readonly string[]) => Promise<unknown[]>;
  readonly find: (box: string, query: ImapQuery, limit: number) => Promise<unknown[]>;
  readonly flag: (box: string, uids: readonly string[], flag: string, on: boolean) => Promise<void>;
  readonly move: (box: string, uids: readonly string[], to: string) => Promise<void>;
  readonly close: () => Promise<void>;
};

export type OpenImap = (login: ImapLogin & { readonly port: number }) => Promise<ImapSession>;

const port = tag<number>({ label: "imap.port", default: 993 });

const opener = tag<OpenImap>({
  label: "imap.open",
  default: async (login) => {
    const client = new ImapFlow({
      host: login.host,
      port: login.port,
      secure: true,
      auth: { user: login.user, accessToken: login.access },
      logger: false,
    });
    await client.connect();

    return {
      usable: () => client.usable,
      folders: async () => client.list(),
      status: async (box) => client.status(box, { messages: true, unseen: true }),
      list: async (box, limit, skip) => {
        const lock = await client.getMailboxLock(box, { readOnly: true });
        try {
          const box = client.mailbox;
          const exists = box ? box.exists : 0;
          const rows: unknown[] = [];
          const query = { uid: true, envelope: true, flags: true, bodyStructure: true };

          const end = exists - skip;
          for await (const m of end > 0
            ? client.fetch(`${Math.max(1, end - limit + 1)}:${end}`, query)
            : []) {
            rows.push(m);
          }
          return { validity: box ? String(box.uidValidity) : "", rows };
        } finally {
          lock.release();
        }
      },
      sources: async (box, uids) => {
        const lock = await client.getMailboxLock(box, { readOnly: true });
        try {
          const found: unknown[] = [];
          for await (const m of uids.length
            ? client.fetch(uids.join(","), { source: true }, { uid: true })
            : []) {
            found.push(m);
          }
          return found;
        } finally {
          lock.release();
        }
      },
      find: async (box, query, limit) => {
        const lock = await client.getMailboxLock(box, { readOnly: true });
        try {
          const sets =
            query.kind === "raw"
              ? [await client.search({ gmraw: query.raw }, { uid: true })]
              : await Promise.all(
                  query.words.map((w) =>
                    client.search(
                      { or: [{ subject: w }, { from: w }, { body: w }] },
                      { uid: true },
                    ),
                  ),
                );

          const [first = [], ...rest] = sets.map((set) => set || []);
          const uids = first
            .filter((uid) => rest.every((set) => set.includes(uid)))
            .toSorted((a, b) => b - a)
            .slice(0, limit);

          const rows: unknown[] = [];
          const fields = { uid: true, envelope: true, flags: true, bodyStructure: true };
          for await (const m of uids.length
            ? client.fetch(uids.join(","), fields, { uid: true })
            : []) {
            rows.push(m);
          }
          return rows;
        } finally {
          lock.release();
        }
      },
      flag: async (box, uids, flag, on) => {
        const lock = await client.getMailboxLock(box);
        try {
          const set = uids.join(",");
          if (on) await client.messageFlagsAdd(set, [flag], { uid: true });
          else await client.messageFlagsRemove(set, [flag], { uid: true });
        } finally {
          lock.release();
        }
      },
      move: async (box, uids, to) => {
        const lock = await client.getMailboxLock(box);
        try {
          await client.messageMove(uids.join(","), to, { uid: true });
        } finally {
          lock.release();
        }
      },
      close: async () => {
        await client.logout().catch(() => client.close());
      },
    };
  },
});

export const imapClient = capsule({
  label: "imap",
  config: { port, open: opener },
  hooks: {
    async start({ config, next, defer }) {
      await next();
      const sessions = new Map<string, Promise<ImapSession>>();
      defer(async () => {
        const open = [...sessions.values()];
        sessions.clear();
        await Promise.all(
          open.map((session) =>
            session.then(
              (s) => s.close(),
              () => undefined,
            ),
          ),
        );
      });

      const door = {
        session: async (login: ImapLogin) => {
          const key = `${login.host} ${login.user}`;
          const kept = sessions.get(key);
          const live = kept ? await kept.catch(() => undefined) : undefined;
          if (live?.usable()) return live;

          const fresh = config.open({
            user: login.user,
            access: login.access,
            host: login.host,
            port: config.port,
          });
          sessions.set(key, fresh);
          fresh.catch(() => sessions.delete(key));
          return fresh;
        },
        using: async <T>(login: ImapLogin, work: (session: ImapSession) => Promise<T>) => {
          const session = await door.session(login);
          const key = `${login.host} ${login.user}`;
          const drop = () => {
            if (sessions.get(key)) sessions.delete(key);
            void session.close().catch(() => undefined);
          };
          login.signal?.addEventListener("abort", drop, { once: true });

          try {
            return await work(session);
          } catch (error) {
            drop();
            throw error;
          } finally {
            login.signal?.removeEventListener("abort", drop);
          }
        },
        folders: (input: ImapLogin) => door.using(input, (s) => s.folders()),
        status: (input: ImapLogin & { readonly box: string }) =>
          door.using(input, (s) => s.status(input.box)),
        list: (
          input: ImapLogin & {
            readonly box: string;
            readonly limit: number;
            readonly skip?: number;
          },
        ) => door.using(input, (s) => s.list(input.box, input.limit, input.skip ?? 0)),
        sources: (input: ImapLogin & { readonly box: string; readonly uids: readonly string[] }) =>
          door.using(input, (s) => s.sources(input.box, input.uids)),
        find: (
          input: ImapLogin & {
            readonly box: string;
            readonly query: ImapQuery;
            readonly limit: number;
          },
        ) => door.using(input, (s) => s.find(input.box, input.query, input.limit)),
        flag: (
          input: ImapLogin & {
            readonly box: string;
            readonly uids: readonly string[];
            readonly flag: string;
            readonly on: boolean;
          },
        ) => door.using(input, (s) => s.flag(input.box, input.uids, input.flag, input.on)),
        move: (
          input: ImapLogin & {
            readonly box: string;
            readonly uids: readonly string[];
            readonly to: string;
          },
        ) => door.using(input, (s) => s.move(input.box, input.uids, input.to)),
      };
      return door;
    },
  },
});
