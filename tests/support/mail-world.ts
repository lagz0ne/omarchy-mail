import { exits } from "@tinkered/cli/test";
import { createScope, type Tag } from "@tinkered/core";
import { makeTestClock, memory } from "@tinkered/core/testing";
import { z } from "zod/mini";

import { routes } from "~/components/requests/index.server";

import { launcher } from "@/app/launcher.server";
import { mail } from "@/mail";
import { embedder, type OpenEmbedder } from "@/mail/embed.server";
import { imapClient, type OpenImap } from "@/mail/imap.server";
import { mailServer } from "@/mail/index.server";
import { keyring, type SecretStore } from "@/mail/keyring.server";
import { mcpRoutes } from "@/mail/mcp.server";
import { backoff, net, type Http } from "@/mail/net.server";
import { type Note, notifier } from "@/mail/notify.server";
import { endServer } from "@/mail/ops.server";
import { mailLoads, mailOps } from "@/mail/ops.server";
import { pusher, type WatchImap } from "@/mail/push.server";
import { browsers, clipboard } from "@/mail/route.server";
import { mailRoutes } from "@/mail/routes.server";
import { smtp, type SendSmtp } from "@/mail/send.server";
import { store } from "@/mail/store.server";
import { runJob } from "@/mail/sync.server";
import { throttle } from "@/mail/throttle.server";
import { ui } from "@/ui";

export const origin = "http://127.0.0.1:6245";

export const mime = [
  "From: Ann Lee <ann@example.org>",
  "Message-ID: <ann-1@example.org>",
  "References: <root@example.org>",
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
  "Message-ID: <plain@example.org>",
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

const concepts: Readonly<Record<string, string>> = {
  hello: "greet",
  hi: "greet",
  greetings: "greet",
  chào: "greet",
  invoice: "money",
  bill: "money",
  hóa: "money",
  đơn: "money",
};

const fakeEmbedder =
  (world: World): OpenEmbedder =>
  () => ({
    on: true,
    ready: () => world.embedReady,
    embed: async (texts) => {
      world.embedded += texts.filter((t) => t.startsWith("passage: ")).length;
      return texts.map((text) => {
        const vec = new Float32Array(32);
        const words =
          text
            .replace(/^(query|passage): /, "")
            .toLowerCase()
            .match(/\p{L}+/gu) ?? [];
        for (const word of words) {
          const concept = concepts[word] ?? word;
          let at = 0;
          for (const c of concept) at = (at * 31 + (c.codePointAt(0) ?? 0)) % 32;
          vec[at] = (vec[at] ?? 0) + 1;
        }
        const norm = Math.hypot(...vec) || 1;
        return vec.map((x) => x / norm);
      });
    },
    close: async () => undefined,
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
  sent: { host: string; user: string; to: readonly string[]; raw: string }[];
  smtpFails: boolean;
  extra: number;
  window: boolean;
  commands: string[];
  opened: string[];
  copied: string[];
  clipboard: boolean;
  calendar: "on" | "denied" | "missing" | "off";
  answered: string[];
  localState: Record<string, string>;
  embedReady: boolean;
  embedded: number;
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
    m9: ["Label_1"],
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

const calApi = "/calendar/v3";

const guarded =
  (handle: Fake[1]): Fake[1] =>
  (world, url, body) =>
    world.calendar === "denied" || world.calendar === "off"
      ? json(
          { error: { code: 403, status: world.calendar === "off" ? "SERVICE_DISABLED" : "" } },
          403,
        )
      : handle(world, url, body);

const calendarList = () =>
  json({
    items: [
      { id: "ann@gmail.com", summary: "Ann", backgroundColor: "#3366ff", primary: true },
      {
        id: "team",
        summary: "Team",
        summaryOverride: "Work",
        backgroundColor: "#f63",
        selected: true,
      },
      { id: "holidays", summary: "Holidays", selected: false },
    ],
  });

const googlePatch = (world: World, url: URL, body: string) => {
  world.answered.push(`google:${decodeURIComponent(url.pathname.split("/").at(-1) ?? "")}:${body}`);
  return json({});
};

const invited = {
  id: "ev1",
  attendees: [
    { email: "org@x.org" },
    { email: "ann@gmail.com", self: true, responseStatus: "needsAction" },
  ],
};

const googleFind = (world: World, url: URL) => {
  const known =
    world.calendar !== "missing" && url.searchParams.get("iCalUID") === "inv-1@google.com";
  return json({ items: known ? [invited] : [] });
};

const teamEvents = (_world: World, url: URL) => {
  if (url.searchParams.get("pageToken")) {
    const retro = {
      id: "t2",
      summary: "Retro",
      start: { date: "2026-12-12" },
      end: { date: "2026-12-13" },
    };
    return json({ items: [retro] });
  }
  const gone = { id: "t1", status: "cancelled", start: { dateTime: "2026-12-11T09:00:00+07:00" } };
  return json({ nextPageToken: "p2", items: [gone] });
};

const planning = {
  id: "ev1_20261211",
  iCalUID: "inv-1@google.com",
  summary: "Planning",
  location: "Room 4",
  hangoutLink: "https://meet.google.com/abc-defg-hij",
  recurringEventId: "ev1",
  start: { dateTime: "2026-12-11T14:00:00+07:00" },
  end: { dateTime: "2026-12-11T15:00:00+07:00" },
  organizer: { email: "org@x.org" },
  attendees: [{ email: "ann@gmail.com", self: true, responseStatus: "tentative" }],
};

const focus = {
  id: "own",
  summary: "Focus",
  start: { dateTime: "2026-12-12T02:00:00Z" },
  end: {},
  organizer: { email: "ann@gmail.com", self: true },
};

const standup = {
  id: "e1",
  iCalUId: "inv-2",
  subject: "Standup",
  type: "occurrence",
  start: { dateTime: "2026-12-11T02:00:00.0000000" },
  end: { dateTime: "2026-12-11T02:15:00.0000000" },
  location: { displayName: "" },
  onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/x" },
  responseStatus: { response: "notResponded" },
  organizer: { emailAddress: { address: "lead@x.org" } },
};

const holiday = {
  id: "e2",
  subject: "Holiday",
  isAllDay: true,
  isOrganizer: true,
  start: { dateTime: "2026-12-24T00:00:00.0000000" },
  end: { dateTime: "2026-12-25T00:00:00.0000000" },
  responseStatus: { response: "organizer" },
};

const calendarView = (_world: World, url: URL) => {
  if (url.searchParams.get("$skip")) {
    const when = { dateTime: "2026-12-11T00:00:00" };
    return json({
      value: [{ id: "e3", subject: "Gone", isCancelled: true, start: when, end: when }],
    });
  }
  const next = `https://graph.microsoft.com${url.pathname}?$skip=1`;
  return json({ "@odata.nextLink": next, value: [standup, holiday] });
};

const graphFind = (world: World, url: URL) => {
  const known = world.calendar !== "missing" && url.searchParams.get("$filter")?.includes("inv-2");
  return json({ value: known ? [{ id: "e1" }] : [] });
};

const graphAnswer = (world: World, url: URL) => {
  world.answered.push(`graph:${url.pathname.split("/").slice(-2).join("/")}`);
  return new Response(null, { status: 202 });
};

const google = "www.googleapis.com";

const graph = "graph.microsoft.com";

const calendarFakes: Fake[] = [
  [at(google, `${calApi}/users/me/calendarList`), guarded(calendarList)],
  [
    (url, method) => at(google, /\/events\/[^/]+$/)(url) && method === "PATCH",
    guarded(googlePatch),
  ],
  [(url) => at(google, /\/events$/)(url) && url.searchParams.has("iCalUID"), guarded(googleFind)],
  [at(google, `${calApi}/calendars/team/events`), guarded(teamEvents)],
  [
    at(google, /^\/calendar\/v3\/calendars\/[^/]+\/events$/),
    guarded(() => json({ items: [planning, focus] })),
  ],
  [
    at(graph, "/v1.0/me/calendars"),
    guarded(() => json({ value: [{ id: "c1", name: "Calendar", hexColor: "#e33" }] })),
  ],
  [at(graph, /\/calendarView$/), guarded(calendarView)],
  [at(graph, "/v1.0/me/events"), guarded(graphFind)],
  [at(graph), guarded(graphAnswer)],
];

const fakes: Fake[] = [
  ...calendarFakes,
  [at("oauth2.googleapis.com"), tokens("g")],
  [at("openidconnect.googleapis.com"), () => json({ email: "ann@gmail.com", name: "Ann" })],
  [at("gmail.googleapis.com", `${gmail}/profile`), () => json({ historyId: "100" })],
  [
    at("gmail.googleapis.com", `${gmail}/messages`),
    (_w, url) => {
      const q = url.searchParams.get("q");
      if (q === "explode") return json({}, 500);
      if (q?.startsWith("before:")) return json({ messages: [{ id: "o1" }, { id: "o2" }] });
      if (q !== null) {
        return json({ messages: q === "invoice" ? [{ id: "m9" }, { id: "m1" }] : [] });
      }
      return json({
        messages:
          url.searchParams.get("labelIds") === "SENT"
            ? [{ id: "m6" }]
            : [{ id: "m1" }, { id: "m2" }, { id: "m3" }],
      });
    },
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
  [
    at("gmail.googleapis.com", `${gmail}/messages/send`),
    (world, _url, body) => {
      const sent = z
        .object({ raw: z.string(), threadId: z.optional(z.string()) })
        .parse(JSON.parse(body));
      world.sent.push({
        host: "gmail.googleapis.com",
        user: sent.threadId ?? "",
        to: [],
        raw: Buffer.from(sent.raw, "base64url").toString(),
      });
      return json({ id: "s1", threadId: sent.threadId ?? "s1" });
    },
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
    embed?: "fake" | "off";
    push?: WatchImap;
    /** Stands before the fakes: it answers a request itself, or hands it on. */
    wrap?: (http: Http) => Http;
    limits?: { timeout: number; rules?: Record<string, { concurrent: number; perSecond: number }> };
  } = {},
) {
  const { wrap, limits } = { wrap: (http: Http) => http, limits: { timeout: 300 }, ...options };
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
    sent: [],
    smtpFails: false,
    extra: 0,
    window: false,
    commands: [],
    opened: [],
    copied: [],
    clipboard: true,
    calendar: "on",
    answered: [],
    localState: {},
    embedReady: true,
    embedded: 0,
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
      list: async (box, limit, skip) => {
        world.imap.push(skip > 0 ? `older:${skip}:${limit}${where(box)}` : `list${where(box)}`);
        if (world.imapDown) throw new Error("connection lost");
        if (skip > 0) {
          const old = (uid: number) => ({
            uid,
            envelope: {
              subject: `Old ${uid}`,
              date: new Date(Date.UTC(2025, 0, uid)),
              from: [{ name: "Old", address: "old@outlook.com" }],
            },
            flags: new Set(["\\Seen"]),
          });
          return { validity: "7", rows: [old(5), old(6)] };
        }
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
      find: async (box, query, limit) => {
        const asked = query.kind === "raw" ? query.raw : query.words.join("+");
        world.imap.push(`find:${box}:${asked}`);
        if (world.imapDown) throw new Error("connection lost");
        if (!asked.includes("invoice")) return [];

        const old = {
          uid: box === "Sent Items" ? 71 : 70,
          envelope: {
            subject: `Old invoice in ${box}`,
            date: "2025-01-02T00:00:00Z",
            from: [{ name: "Shop", address: "shop@example.org" }],
          },
          flags: new Set(["\\Seen"]),
        };
        return [old].slice(0, limit);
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

  const sendSmtp: SendSmtp = async (login, mail) => {
    if (world.smtpFails) throw new Error("535 5.7.139 Authentication unsuccessful");
    world.sent.push({
      host: login.host,
      user: login.user,
      to: mail.to,
      raw: new TextDecoder().decode(mail.raw),
    });
    return "250 2.0.0 OK";
  };

  const stop = new AbortController();
  const clients =
    options.clients === "none"
      ? {}
      : { google: { id: "g-id", secret: "g-secret" }, microsoft: { id: "m-id" } };
  const server = await createScope({
    clock: options.clock,
    tags: [backoff(1), endServer(() => undefined), ...(options.tags ?? [])],
    observe: {
      log: (entry) =>
        void world.logs.push({ message: entry.message, attributes: entry.attributes }),
    },
    capsules: [
      exits({ file: process.env.TINKER_EXITS }),
      store({ file: ":memory:" }),
      throttle({ work: runJob, slow: 150, ...limits }),
      net({ fetch: wrap(http) }),
      keyring({ store: secrets }),
      imapClient({ open }),
      options.push ? pusher({ watch: options.push, first: 1, every: 20 }) : pusher({ on: false }),
      options.embed === "off" ? embedder() : embedder({ open: fakeEmbedder(world) }),
      smtp({ send: sendSmtp }),
      notifier({ send: async (note) => void world.notes.push(note) }),
      browsers({
        home: "/home/me",
        read: async (path) => world.localState[path] ?? null,
        which: (bin) => ["microsoft-edge-stable", "chromium", "firefox"].includes(bin),
        spawn: (argv) => void world.opened.push(argv.join(" ")),
      }),
      clipboard({
        copy: async (text) => {
          world.copied.push(text);
          return world.clipboard;
        },
      }),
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
      ui(),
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
