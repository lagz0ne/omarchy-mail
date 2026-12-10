import type { OpenImap } from "@/mail/imap.server";
import type { Http } from "@/mail/net.server";

import {
  type DemoEvent,
  type DemoInvite,
  type DemoMail,
  events,
  mails,
  me,
  type Person,
} from "./data";

const json = (value: unknown, status = 200) => Response.json(value, { status });

const who = (p: Person) => `"${p.name}" <${p.address}>`;

const two = (n: number) => String(n).padStart(2, "0");

const stamp = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}T${two(d.getHours())}${two(d.getMinutes())}00`;
};

const london = [
  "BEGIN:VTIMEZONE",
  "TZID:Europe/London",
  "BEGIN:STANDARD",
  "DTSTART:19701025T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0000",
  "TZNAME:GMT",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:19700329T010000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "TZOFFSETFROM:+0000",
  "TZOFFSETTO:+0100",
  "TZNAME:BST",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
];

const ics = (invite: DemoInvite, organizer: Person) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Demo//EN",
    "METHOD:REQUEST",
    ...london,
    "BEGIN:VEVENT",
    `UID:${invite.uid}`,
    `SUMMARY:${invite.title}`,
    `DTSTART;TZID=Europe/London:${stamp(invite.at)}`,
    `DTEND;TZID=Europe/London:${stamp(invite.at + invite.minutes * 60_000)}`,
    `LOCATION:${invite.where}`,
    ...(invite.call ? [`DESCRIPTION:Join: ${invite.call}`, `URL:${invite.call}`] : []),
    ...(invite.rule ? [`RRULE:${invite.rule}`] : []),
    `ORGANIZER;CN=${organizer.name}:mailto:${organizer.address}`,
    ...invite.people.map(
      (p) =>
        `ATTENDEE;CN=${p.name};PARTSTAT=${p.address === organizer.address ? "ACCEPTED" : "NEEDS-ACTION"}:mailto:${p.address}`,
    ),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

const page = (html: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d1f21;max-width:620px">${html}</div>`;

export const mimeOf = (m: DemoMail, now: number) => {
  const to = m.account === "home" ? me.home : me.work;
  const head = [
    `From: ${who(m.from)}`,
    `To: ${who(m.folder === "sent" ? { name: "Priya Shah", address: "priya@harborlane.studio" } : to)}`,
    `Subject: ${m.subject}`,
    `Date: ${new Date(now - m.ago).toUTCString()}`,
    `Message-ID: <${m.id}@demo.mail>`,
    "MIME-Version: 1.0",
  ];
  const html = ["Content-Type: text/html; charset=utf-8", "", page(m.html)];
  const extra = [
    ...(m.invite
      ? [["Content-Type: text/calendar; method=REQUEST; charset=utf-8", "", ics(m.invite, m.from)]]
      : []),
    ...(m.file
      ? [
          [
            `Content-Type: ${m.file.type}; name="${m.file.name}"`,
            `Content-Disposition: attachment; filename="${m.file.name}"`,
            "Content-Transfer-Encoding: base64",
            "",
            Buffer.alloc(m.file.text === "photos" ? 3_400_000 : 1_850_000, m.file.text)
              .toString("base64")
              .replace(/.{76}/g, "$&\r\n"),
          ],
        ]
      : []),
  ];
  if (extra.length === 0) return [...head, ...html, ""].join("\r\n");

  const parts = [html, ...extra].map((p) => ["--demo", ...p].join("\r\n"));
  return [
    ...head,
    'Content-Type: multipart/mixed; boundary="demo"',
    "",
    ...parts,
    "--demo--",
    "",
  ].join("\r\n");
};

export type DemoState = {
  readonly now: number;
  readonly mail: Map<string, DemoMail & { labels: Set<string> }>;
  readonly answered: string[];
};

export const demoState = (): DemoState => {
  const now = Date.now();
  const mail = new Map(
    mails().map((m) => {
      const labels = new Set([
        m.folder === "sent" ? "SENT" : "INBOX",
        ...(m.unread ? ["UNREAD"] : []),
        ...(m.starred ? ["STARRED"] : []),
      ]);
      return [m.id, { ...m, labels }];
    }),
  );
  return { now, mail, answered: [] };
};

const idToken = (claims: object) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;

const gmailApi = "/gmail/v1/users/me";

const homeMail = (state: DemoState, label: string) =>
  [...state.mail.values()]
    .filter((m) => m.account === "home" && m.labels.has(label))
    .toSorted((a, b) => a.ago - b.ago);

const gmailMeta = (state: DemoState, id: string) => {
  const m = state.mail.get(id);
  if (!m) return json({}, 404);

  return json({
    id,
    threadId: `t-${id}`,
    labelIds: [...m.labels],
    snippet: m.html
      .replaceAll(/<[^>]+>/g, " ")
      .replaceAll(/\s+/g, " ")
      .trim()
      .slice(0, 140),
    internalDate: String(state.now - m.ago),
    payload: {
      mimeType: m.file || m.invite ? "multipart/mixed" : "text/html",
      headers: [
        { name: "From", value: who(m.from) },
        { name: "Subject", value: m.subject },
        { name: "To", value: who(me.home) },
      ],
    },
  });
};

const gmailMessage = (state: DemoState, url: URL) => {
  const id = url.pathname.split("/").at(-1) ?? "";
  const m = state.mail.get(id);
  if (url.searchParams.get("format") !== "raw") return gmailMeta(state, id);
  if (!m) return json({}, 404);

  return json({ raw: Buffer.from(mimeOf(m, state.now)).toString("base64url") });
};

const gmailList = (state: DemoState, url: URL) => {
  if (url.searchParams.get("q") !== null) return json({ messages: [] });

  const label = url.searchParams.get("labelIds") ?? "INBOX";
  return json({ messages: homeMail(state, label).map((m) => ({ id: m.id })) });
};

type Modify = { ids?: string[]; addLabelIds?: string[]; removeLabelIds?: string[] };

const relabel = (state: DemoState, id: string, asked: Modify) => {
  const m = state.mail.get(id);
  for (const l of asked.removeLabelIds ?? []) m?.labels.delete(l);
  for (const l of asked.addLabelIds ?? []) m?.labels.add(l);
};

const gmailModify = (state: DemoState, body: string) => {
  const asked = JSON.parse(body || "{}") as Modify;
  for (const id of asked.ids ?? []) relabel(state, id, asked);

  return json({});
};

const gmailLabels = () =>
  json({
    labels: [
      { id: "INBOX", name: "INBOX", type: "system" },
      { id: "SENT", name: "SENT", type: "system" },
      { id: "STARRED", name: "STARRED", type: "system" },
      { id: "TRASH", name: "TRASH", type: "system" },
      { id: "SPAM", name: "SPAM", type: "system" },
      { id: "UNREAD", name: "UNREAD", type: "system" },
      { id: "Label_1", name: "Travel", type: "user" },
      { id: "Label_2", name: "Receipts", type: "user" },
    ],
  });

const gmailLabel = (state: DemoState, url: URL) => {
  const id = decodeURIComponent(url.pathname.split("/").at(-1) ?? "");
  const all = homeMail(state, id);
  return json({
    id,
    messagesTotal: all.length,
    messagesUnread: all.filter((m) => m.labels.has("UNREAD")).length,
  });
};

const minutes = 60_000;

const googleWhen = (e: DemoEvent, at: number) =>
  e.allDay
    ? { date: new Date(at).toISOString().slice(0, 10) }
    : { dateTime: new Date(at).toISOString() };

const googleOrganizer = (e: DemoEvent) =>
  e.mine
    ? { organizer: { email: me.home.address, self: true }, attendees: [] }
    : {
        organizer: { email: "jess.moreno@fernmail.net" },
        attendees: [{ email: me.home.address, self: true, responseStatus: e.answer ?? "accepted" }],
      };

const googleEvent = (e: DemoEvent) => ({
  id: e.id,
  iCalUID: e.uid ?? `${e.id}@carterhome.net`,
  status: "confirmed",
  summary: e.title,
  location: e.where ?? "",
  hangoutLink: e.call ?? "",
  start: googleWhen(e, e.at),
  end: googleWhen(e, e.at + e.minutes * minutes),
  recurringEventId: e.repeats ? `${e.id}-series` : undefined,
  ...googleOrganizer(e),
});

const graphTime = (at: number) => ({
  dateTime: new Date(at).toISOString().replace("Z", "0000"),
  timeZone: "UTC",
});

const graphSaid = {
  accepted: "accepted",
  tentative: "tentativelyAccepted",
  declined: "declined",
  needsAction: "notResponded",
} as const;

const graphPeople = (e: DemoEvent) => ({
  isOrganizer: Boolean(e.mine),
  responseStatus: { response: e.mine ? "organizer" : graphSaid[e.answer ?? "accepted"] },
  organizer: { emailAddress: { address: e.mine ? me.work.address : "priya@harborlane.studio" } },
});

const graphEvent = (e: DemoEvent) => ({
  id: e.id,
  iCalUId: e.uid ?? `${e.id}@harborlane.studio`,
  subject: e.title,
  isCancelled: false,
  isAllDay: Boolean(e.allDay),
  type: e.repeats ? "occurrence" : "singleInstance",
  start: graphTime(e.at),
  end: graphTime(e.at + e.minutes * minutes),
  location: { displayName: e.where ?? "" },
  onlineMeeting: e.call ? { joinUrl: e.call } : null,
  ...graphPeople(e),
});

const eventsOf = (account: "home" | "work") => events().filter((e) => e.account === account);

type Handler = (state: DemoState, url: URL, body: string, method: string) => Response;

const at = (host: string, path?: RegExp) => (url: URL) =>
  url.host === host && (path === undefined || path.test(url.pathname));

const google = "www.googleapis.com";

const graph = "graph.microsoft.com";

const routes: [(url: URL, method: string) => boolean, Handler][] = [
  [
    at("oauth2.googleapis.com"),
    () => json({ access_token: "demo-g", expires_in: 3600, refresh_token: "demo-g-rt" }),
  ],
  [at("openidconnect.googleapis.com"), () => json({ email: me.home.address, name: me.home.name })],
  [
    at("login.microsoftonline.com"),
    () =>
      json({
        access_token: "demo-m",
        expires_in: 3600,
        refresh_token: "demo-m-rt",
        id_token: idToken({ email: me.work.address, name: me.work.name }),
      }),
  ],
  [at("gmail.googleapis.com", /\/profile$/), () => json({ historyId: "500" })],
  [at("gmail.googleapis.com", /\/history$/), () => json({ historyId: "500" })],
  [at("gmail.googleapis.com", /\/labels$/), gmailLabels],
  [at("gmail.googleapis.com", /\/labels\/[^/]+$/), gmailLabel],
  [at("gmail.googleapis.com", /\/(modify|batchModify)$/), (s, _u, body) => gmailModify(s, body)],
  [at("gmail.googleapis.com", /\/messages\/send$/), () => json({ id: "sent", threadId: "sent" })],
  [
    at("gmail.googleapis.com", /\/trash$/),
    (s, u) =>
      gmailModify(
        s,
        JSON.stringify({
          ids: [u.pathname.split("/").at(-2)],
          addLabelIds: ["TRASH"],
          removeLabelIds: ["INBOX"],
        }),
      ),
  ],
  [at("gmail.googleapis.com", new RegExp(`^${gmailApi}/messages$`)), (s, u) => gmailList(s, u)],
  [at("gmail.googleapis.com", /\/messages\/[^/]+$/), (s, u) => gmailMessage(s, u)],
  [
    at(google, /\/users\/me\/calendarList$/),
    () =>
      json({
        items: [{ id: "primary", summary: "Personal", backgroundColor: "#4f8cff", primary: true }],
      }),
  ],
  [
    (url, method) => at(google, /\/events\/[^/]+$/)(url) && method === "PATCH",
    (s, u) => {
      s.answered.push(`google:${u.pathname}`);
      return json({});
    },
  ],
  [
    (url) => at(google, /\/events$/)(url) && url.searchParams.has("iCalUID"),
    (_s, u) =>
      json({
        items: eventsOf("home")
          .filter((e) => e.uid === u.searchParams.get("iCalUID"))
          .map(googleEvent),
      }),
  ],
  [at(google, /\/events$/), () => json({ items: eventsOf("home").map(googleEvent) })],
  [
    at(graph, /\/me\/calendars$/),
    () =>
      json({
        value: [
          { id: "work", name: "Work", hexColor: "#e8743b" },
          { id: "studio", name: "Studio", hexColor: "#2fb380" },
        ],
      }),
  ],
  [
    at(graph, /\/calendarView$/),
    (_s, u) => {
      const id = u.pathname.split("/").at(-2);
      return json({
        value: eventsOf("work")
          .filter((e) => (e.calendar === "Studio") === (id === "studio"))
          .map(graphEvent),
      });
    },
  ],
  [
    at(graph, /\/me\/events$/),
    (_s, u) => {
      const uid = /'([^']+)'/.exec(u.searchParams.get("$filter") ?? "")?.[1];
      return json({
        value: eventsOf("work")
          .filter((e) => e.uid === uid)
          .map(graphEvent),
      });
    },
  ],
  [
    at(graph),
    (s, u) => {
      s.answered.push(`graph:${u.pathname}`);
      return new Response(null, { status: 202 });
    },
  ],
];

export const demoHttp =
  (state: DemoState): Http =>
  async (request) => {
    const url = new URL(request.url);
    const body = await request.text();
    const found = routes.find(([fits]) => fits(url, request.method));
    return found
      ? found[1](state, url, body, request.method)
      : new Response("not in the demo", { status: 404 });
  };

const folders = [
  { path: "INBOX", name: "INBOX", specialUse: "\\Inbox", flags: new Set() },
  { path: "Sent Items", name: "Sent Items", specialUse: "\\Sent", flags: new Set() },
  { path: "Archive", name: "Archive", specialUse: "\\Archive", flags: new Set() },
  { path: "Deleted Items", name: "Deleted Items", specialUse: "\\Trash", flags: new Set() },
  { path: "Junk Email", name: "Junk Email", specialUse: "\\Junk", flags: new Set() },
  { path: "Clients", name: "Clients", flags: new Set() },
];

const boxOf = { INBOX: "INBOX", "Sent Items": "SENT" } as const;

export const demoImap =
  (state: DemoState): OpenImap =>
  async () => {
    const uidOf = (id: string) => Number(id.replace(/\D/g, "")) + (id.startsWith("s") ? 500 : 100);
    const rowsIn = (box: string) =>
      [...state.mail.values()]
        .filter(
          (m) => m.account === "work" && m.labels.has(boxOf[box as keyof typeof boxOf] ?? box),
        )
        .toSorted((a, b) => a.ago - b.ago);
    const byUid = (uid: string) =>
      [...state.mail.values()].find((m) => m.account === "work" && String(uidOf(m.id)) === uid);

    return {
      usable: () => true,
      folders: async () => folders,
      status: async (box) => ({
        path: box,
        messages: rowsIn(box).length,
        unseen: rowsIn(box).filter((m) => m.labels.has("UNREAD")).length,
      }),
      list: async (box, limit, skip) => ({
        validity: "1",
        rows: rowsIn(box)
          .slice(skip, skip + limit)
          .map((m) => ({
            uid: uidOf(m.id),
            envelope: {
              messageId: `<${m.id}@demo.mail>`,
              subject: m.subject,
              date: new Date(state.now - m.ago),
              from: [m.from],
              to: [me.work],
            },
            flags: new Set([
              ...(m.labels.has("UNREAD") ? [] : ["\\Seen"]),
              ...(m.labels.has("STARRED") ? ["\\Flagged"] : []),
            ]),
            bodyStructure: { type: m.file || m.invite ? "multipart/mixed" : "text/html" },
          })),
      }),
      sources: async (_box, uids) =>
        uids.flatMap((uid) => {
          const m = byUid(uid);
          return m
            ? [{ uid: Number(uid), source: new TextEncoder().encode(mimeOf(m, state.now)) }]
            : [];
        }),
      find: async () => [],
      flag: async (_box, uids, flag, on) => {
        const label = flag === "\\Seen" ? "UNREAD" : "STARRED";
        const add = flag === "\\Seen" ? !on : on;
        for (const uid of uids) {
          const m = byUid(uid);
          if (add) m?.labels.add(label);
          else m?.labels.delete(label);
        }
      },
      move: async (_box, uids, to) => {
        for (const uid of uids) {
          const m = byUid(uid);
          m?.labels.delete("INBOX");
          m?.labels.add(to);
        }
      },
      close: async () => undefined,
    };
  };
