import { exits } from "@tinkered/cli/test";
import { createScope, type Tag } from "@tinkered/core";
import { makeTestClock, memory } from "@tinkered/core/testing";
import { z } from "zod";

import { routes } from "~/components/requests/index.server";

import { launcher } from "@/app/launcher.server";
import { mail } from "@/mail";
import { imapClient, type OpenImap } from "@/mail/imap.server";
import { mailServer } from "@/mail/index.server";
import { keyring, type SecretStore } from "@/mail/keyring.server";
import { mcpRoutes } from "@/mail/mcp.server";
import { backoff, net, type Http } from "@/mail/net.server";
import { type Note, notifier } from "@/mail/notify.server";
import { mailLoads, mailOps } from "@/mail/ops.server";
import { mailRoutes } from "@/mail/routes.server";
import { store } from "@/mail/store.server";
import { runJob } from "@/mail/sync.server";
import { throttle } from "@/mail/throttle.server";

export const origin = "http://127.0.0.1:6245";

export const mime = [
  "From: Ann Lee <ann@example.org>",
  "To: Me <me@example.org>, Bo <bo@example.org>",
  "Cc: Cy <cy@example.org>",
  "Subject: Hello there",
  "Date: Wed, 25 Nov 2026 09:30:00 +0000",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="mix"',
  "",
  "--mix",
  'Content-Type: multipart/related; boundary="rel"',
  "",
  "--rel",
  "Content-Type: text/html; charset=utf-8",
  "",
  '<p onclick="steal()">Hi <b>there</b></p><script>alert(1)</script>',
  '<img src="cid:logo@x"><img src="https://img.example/a.png" width="600" height="200" alt="Banner"><img src="https://t.example/p.gif" width="1" height="1"><a href="https://x.org">link</a>',
  "--rel",
  "Content-Type: image/png",
  "Content-ID: <logo@x>",
  "Content-Transfer-Encoding: base64",
  "",
  "iVBORw0KGgo=",
  "--rel--",
  "--mix",
  'Content-Type: text/plain; name="notes.txt"',
  'Content-Disposition: attachment; filename="notes.txt"',
  "",
  "the notes",
  "--mix--",
  "",
].join("\r\n");

export const plain = [
  "From: bo@example.org",
  "Subject: Plain",
  "Content-Type: text/plain",
  "",
  "See https://x.org/a?b=1 <now>",
  "",
].join("\r\n");

const json = (value: unknown, status = 200) => Response.json(value, { status });

const gmeta = (id: string, labels: string[]) =>
  json({
    id,
    threadId: `t-${id}`,
    labelIds: labels,
    snippet: `snippet ${id} it&#39;s &amp; more`,
    internalDate: String(Date.UTC(2026, 10, 20) + Number(id.slice(1)) * 1000),
    payload: {
      mimeType: id === "m1" ? "multipart/mixed" : "text/plain",
      headers: [
        { name: "From", value: id === "m1" ? '"Ann Lee" <ann@example.org>' : "bo@example.org" },
        { name: "Subject", value: `Subject ${id}` },
      ],
    },
  });

export type World = {
  requests: Request[];
  history: "pages" | "dead" | "broken";
  imapDown: boolean;
  imap: string[];
  noIdentity: boolean;
  noRefresh: boolean;
  rawFails: boolean;
  markFails: boolean;
  busy: number;
  broken: "none" | "garbage" | "shape" | "cut" | "down" | "stall";
  logs: { message: string; attributes: Record<string, unknown> }[];
  notes: Note[];
  extra: number;
  window: boolean;
  commands: string[];
};

type Fake = [
  (url: URL, method: string) => boolean,
  (world: World, url: URL, body: string) => Response,
];

const gmail = "/gmail/v1/users/me";

const at = (host: string, path?: string | RegExp) => (url: URL) =>
  url.host === host &&
  (path === undefined ||
    (typeof path === "string" ? url.pathname === path : path.test(url.pathname)));

const historyPage = (world: World, url: URL) => {
  const answers = {
    dead: () => json({}, 404),
    broken: () => json({}, 500),
    pages: () =>
      url.searchParams.get("pageToken")
        ? json({ historyId: "120", history: [{ messagesDeleted: [{ message: { id: "m2" } }] }] })
        : json({
            historyId: "110",
            nextPageToken: "p2",
            history: [{ messages: [{ id: "m1" }, { id: "m4" }, { id: "m5" }] }],
          }),
  };
  return answers[world.history]();
};

const gmailMessage = (url: URL) => {
  const id = url.pathname.split("/").at(-1) ?? "";
  if (url.searchParams.get("format") === "raw") {
    return json({ raw: Buffer.from(id === "m2" ? plain : mime).toString("base64url") });
  }
  const labels: Record<string, string[] | null> = {
    m1: ["INBOX", "UNREAD", "STARRED"],
    m3: ["CATEGORY_UPDATES"],
    m6: ["SENT"],
    m4: ["INBOX", "UNREAD"],
    m5: null,
  };
  const found = id in labels ? labels[id] : ["INBOX"];
  return found ? gmeta(id, found) : json({}, 404);
};

const tokens = (prefix: string) => (world: World, _url: URL, body: string) =>
  json({
    access_token: body.includes("grant_type=refresh_token") ? `${prefix}-at2` : `${prefix}-at`,
    expires_in: 3600,
    refresh_token: world.noRefresh ? undefined : `${prefix}-rt`,
  });

const idToken = (claims: object) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;

const microsoftTokens = (world: World, url: URL, body: string) => {
  const answer = tokens("m")(world, url, body);
  if (body.includes("grant_type=refresh_token")) return answer;
  return json({
    access_token: "m-at",
    expires_in: 3600,
    refresh_token: world.noRefresh ? undefined : "m-rt",
    id_token: world.noIdentity ? idToken({ name: "Bo" }) : idToken({ email: "bo@outlook.com" }),
  });
};

const gmailTokens = (world: World, url: URL, body: string) => {
  const answer = tokens("t")(world, url, body);
  if (body.includes("grant_type=refresh_token")) return answer;
  return json({
    access_token: "t-at",
    expires_in: 3600,
    refresh_token: world.noRefresh ? undefined : "t-rt",
    id_token: idToken({ email: "cy@gmail.com", name: "Cy" }),
  });
};

const gmailFolders = [
  { path: "INBOX", name: "INBOX", specialUse: "\\Inbox", flags: new Set() },
  { path: "[Gmail]", name: "[Gmail]", flags: new Set(["\\Noselect"]) },
  { path: "[Gmail]/All Mail", name: "All Mail", specialUse: "\\All", flags: new Set() },
  { path: "[Gmail]/Sent Mail", name: "Sent Mail", specialUse: "\\Sent", flags: new Set() },
  { path: "[Gmail]/Spam", name: "Spam", specialUse: "\\Junk", flags: new Set() },
  { path: "[Gmail]/Trash", name: "Trash", specialUse: "\\Trash", flags: new Set() },
];

const imapFolders = [
  { path: "INBOX", name: "INBOX", specialUse: "\\Inbox", flags: new Set() },
  { path: "Sent Items", name: "Sent Items", specialUse: "\\Sent", flags: new Set() },
  { path: "Projects", name: "Projects", flags: new Set() },
  { path: "Archive", name: "Archive", specialUse: "\\Archive", flags: new Set() },
  { path: "[Root]", name: "[Root]", flags: new Set(["\\Noselect"]) },
];

const sentRows = [
  {
    uid: 31,
    envelope: { subject: "Sent one", from: [{ name: "Bo", address: "bo@outlook.com" }] },
    flags: new Set(["\\Seen"]),
  },
];

const imapRows = [
  {
    uid: 11,
    envelope: {
      messageId: "<t11@x>",
      subject: "IMAP one",
      date: new Date(Date.UTC(2026, 10, 21)),
      from: [{ name: "Cy", address: "cy@outlook.com" }],
    },
    flags: new Set(["\\Flagged"]),
    bodyStructure: { type: "multipart/mixed" },
  },
  {
    uid: 12,
    envelope: {
      subject: "IMAP two",
      date: "2026-11-22T00:00:00Z",
      from: [{ address: "dee@outlook.com" }],
    },
    flags: new Set(["\\Seen"]),
    bodyStructure: { type: "text/plain" },
  },
];

const fakes: Fake[] = [
  [at("oauth2.googleapis.com"), tokens("g")],
  [at("openidconnect.googleapis.com"), () => json({ email: "ann@gmail.com", name: "Ann" })],
  [at("gmail.googleapis.com", `${gmail}/profile`), () => json({ historyId: "100" })],
  [
    at("gmail.googleapis.com", `${gmail}/messages`),
    (_w, url) =>
      json({
        messages:
          url.searchParams.get("labelIds") === "SENT"
            ? [{ id: "m6" }]
            : [{ id: "m1" }, { id: "m2" }, { id: "m3" }],
      }),
  ],
  [
    at("gmail.googleapis.com", `${gmail}/labels`),
    () =>
      json({
        labels: [
          { id: "CATEGORY_UPDATES", name: "CATEGORY_UPDATES", type: "system" },
          { id: "SENT", name: "SENT", type: "system" },
          { id: "Label_2", name: "Travel", type: "user" },
          { id: "INBOX", name: "INBOX", type: "system" },
          { id: "Label_1", name: "Receipts", type: "user" },
          { id: "UNREAD", name: "UNREAD", type: "system" },
        ],
      }),
  ],
  [
    at("gmail.googleapis.com", /\/labels\/\w+$/),
    (_w, url) =>
      json({
        id: url.pathname.split("/").at(-1),
        messagesTotal: 120,
        messagesUnread: url.pathname.endsWith("/INBOX") ? 7 : 2,
      }),
  ],
  [at("gmail.googleapis.com", `${gmail}/history`), historyPage],
  [
    at("gmail.googleapis.com", /\/(modify|batchModify)$/),
    (world) => json({}, world.markFails ? 500 : 200),
  ],
  [at("gmail.googleapis.com", /\/trash$/), () => json({})],
  [at("gmail.googleapis.com", /\/messages\/\w+$/), (_w, url) => gmailMessage(url)],
  [at("login.microsoftonline.com"), microsoftTokens],
  [at("www.googleapis.com", "/oauth2/v3/token"), gmailTokens],
  [
    at("img.example", "/a.png"),
    () => new Response(new Uint8Array([137, 80]), { headers: { "content-type": "image/png" } }),
  ],
  [at("img.example"), () => new Response("<html>", { headers: { "content-type": "text/html" } })],
  [
    at("shop.example", "/"),
    () =>
      new Response(
        `<html><head><link rel="shortcut icon" href="/i.png" sizes="32x32"><link rel=stylesheet href=/s.css><link rel="mask-icon" href="/m.svg"></head></html>`,
        { headers: { "content-type": "text/html" } },
      ),
  ],
  [
    at("shop.example", "/i.png"),
    () => new Response(new Uint8Array(100).fill(7), { headers: { "content-type": "image/png" } }),
  ],
];

const batchBody = z.object({
  ids: z.array(z.string()),
  addLabelIds: z.array(z.string()),
  removeLabelIds: z.array(z.string()),
});

export async function boot(
  options: {
    clients?: "both" | "none";
    syncEvery?: number;
    clock?: ReturnType<typeof makeTestClock>;
    tags?: readonly Tag.Binding<unknown>[];
  } = {},
) {
  const world: World = {
    requests: [],
    history: "pages",
    imapDown: false,
    imap: [],
    noIdentity: false,
    noRefresh: false,
    rawFails: false,
    markFails: false,
    busy: 0,
    broken: "none",
    logs: [],
    notes: [],
    extra: 0,
    window: false,
    commands: [],
  };
  const kept = new Map<string, string>();
  const http: Http = async (request) => {
    world.requests.push(request.clone());
    const url = new URL(request.url);
    const body = await request.text();
    const found = fakes.find(([fits]) => fits(url, request.method));
    const breaks = {
      none: () => undefined,
      garbage: () => new Response("<html>oops", { status: 200 }),
      shape: () => json({ unexpected: true }),
      cut: () =>
        new Response(
          new ReadableStream({
            start: (c) => {
              c.enqueue(new TextEncoder().encode('{"historyId": "1'));
              c.error(new Error("connection reset"));
            },
          }),
        ),
      down: () => Promise.reject(new TypeError("fetch failed: ECONNREFUSED")),
      stall: () =>
        new Promise<Response>((_, reject) =>
          request.signal.addEventListener("abort", () => reject(request.signal.reason)),
        ),
    };
    const broken = url.host === "gmail.googleapis.com" ? breaks[world.broken]() : undefined;
    if (broken) return broken;
    if (url.host === "gmail.googleapis.com" && world.busy > 0) {
      world.busy--;
      return new Response("{}", {
        status: 429,
        headers: { "retry-after": world.busy > 1 ? "0" : "" },
      });
    }

    return found ? found[1](world, url, body) : new Response("unknown", { status: 599 });
  };
  const secrets: SecretStore = {
    get: async ({ name }) => kept.get(name) ?? null,
    set: async ({ name, value }) => void kept.set(name, value),
    delete: async ({ name }) => kept.delete(name),
  };
  const open: OpenImap = async (login) => {
    const known = { "outlook.office365.com": "bo@outlook.com", "imap.gmail.com": "cy@gmail.com" };
    const owner = Object.entries(known).find(([host]) => host === login.host)?.[1];
    if (world.imapDown || login.user !== owner) throw new Error("AUTHENTICATE failed");
    world.imap.push(`login:${login.host}`);
    let usable = true;

    const where = (box: string) => (box === "INBOX" ? "" : `@${box}`);
    const rowsIn = (box: string) =>
      box === "INBOX" ? imapRows : box === "Sent Items" ? sentRows : [];
    return {
      usable: () => usable,
      folders: async () => (login.host === "imap.gmail.com" ? gmailFolders : imapFolders),
      status: async (box) => {
        const rows = rowsIn(box);
        const unseen = rows.filter((r) => !r.flags.has("\\Seen")).length;
        return { path: box, messages: rows.length + 40, unseen: unseen + 3 };
      },
      list: async (box, limit) => {
        world.imap.push(`list${where(box)}`);
        if (world.imapDown) throw new Error("connection lost");
        const extra = Array.from({ length: box === "INBOX" ? world.extra : 0 }, (_, i) => ({
          uid: 90 + i,
          envelope: { subject: `New ${i}`, from: [{ name: "Eve", address: "eve@outlook.com" }] },
          flags: new Set<string>(),
        }));
        return { validity: "7", rows: [...rowsIn(box), ...extra].slice(0, limit) };
      },
      sources: async (box, uids) => {
        const what = uids.length === 1 ? `source:${uids[0]}` : `sources:${uids.join(",")}`;
        world.imap.push(`${what}${where(box)}`);
        const known = world.rawFails
          ? []
          : uids.filter((uid) => rowsIn(box).some((r) => String(r.uid) === uid));
        return known.map((uid) => ({ uid: Number(uid), source: new TextEncoder().encode(plain) }));
      },
      flag: async (box, uids, flag, on) => {
        const what = flag === "\\Seen" ? "flag" : "flagged";
        world.imap.push(`${what}:${uids.join(",")}:${on}${where(box)}`);
      },
      move: async (box, uids, to) => {
        world.imap.push(`move:${uids.join(",")}${where(box)}>${to}`);
      },
      close: async () => {
        usable = false;
        world.imap.push("logout");
      },
    };
  };

  const stop = new AbortController();
  const clients =
    options.clients === "none"
      ? {}
      : { google: { id: "g-id", secret: "g-secret" }, microsoft: { id: "m-id" } };
  const server = await createScope({
    clock: options.clock,
    tags: [backoff(1), ...(options.tags ?? [])],
    observe: {
      log: (entry) =>
        void world.logs.push({ message: entry.message, attributes: entry.attributes }),
    },
    capsules: [
      exits({ file: process.env.TINKER_EXITS }),
      store({ file: ":memory:" }),
      throttle({ work: runJob, slow: 150, timeout: 300 }),
      net({ fetch: http }),
      keyring({ store: secrets }),
      imapClient({ open }),
      notifier({ send: async (note) => void world.notes.push(note) }),
      launcher({
        origin,
        profileDir: "/tmp/mail-window",
        run: async (argv) => {
          world.commands.push(argv.join(" "));
          if (argv[0] === "hyprctl" && argv[1] === "clients") {
            const out = world.window
              ? [{ class: "chrome-127.0.0.1__-OmarchyMail", address: "0xabc" }]
              : [];
            return { code: 0, out: JSON.stringify(out) };
          }
          return { code: argv[0] === "which" && argv[1] !== "chromium" ? 1 : 0, out: "" };
        },
        spawn: (argv) => void world.commands.push(`spawn ${argv[0]} ${argv[1]}`),
      }),
      mailServer({
        clients,
        origin,
        signer: "test-key",
        syncEvery: options.syncEvery ?? 0,
      }),
      mail.board({ serve: true, load: mailLoads }),
      mail.api({ implement: mailOps }),
      routes({ stop: stop.signal, table: { ...mailRoutes, ...mcpRoutes } }),
      memory.server({ services: [mail.board, mail.api] }),
    ],
  }).ready;
  const tab = await createScope({
    capsules: [
      exits({ file: process.env.TINKER_EXITS }),
      memory.client({ peer: server }),
      mail.board({ read: memory.client }),
      mail.api({ remote: memory.client }),
    ],
  }).ready;

  const fetchRoute = server.resolve(routes).fetch;
  const get = async (path: string, init?: RequestInit) => {
    const reply = await fetchRoute(new Request(new URL(path, origin), init), server);
    if (!reply) throw new Error(`no route: ${path}`);
    return reply;
  };

  const signIn = async (provider: "google" | "microsoft" | "gmail") => {
    const start = await get(`/oauth/start/${provider}`);
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
    const path = provider === "google" ? "/oauth/callback" : "/";
    const back = await get(`${path}?code=c-${provider}&state=${state}`);
    return { start, back };
  };

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    stop.abort();
    await tab.close();
    await server.close();
  };

  const batches = async () =>
    Promise.all(
      world.requests
        .filter((r) => r.url.endsWith("/messages/batchModify"))
        .map(async (r) => batchBody.parse(await r.clone().json())),
    );

  return { world, kept, server, tab, get, signIn, close, batches };
}

export async function until(ok: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}
