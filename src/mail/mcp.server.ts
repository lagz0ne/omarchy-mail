import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { routes } from "~/components/requests/index.server";

import { focusWindow, openWindow } from "@/app/launcher.server";

import { loadCalendarStates, loadEvents } from "./calendar.server";
import { origin } from "./config.server";
import { goto, mailAction } from "./contract";
import { nearestMail } from "./meaning.server";
import { actMany, markMany, ownerOf, sourceOf, syncNow, threadOf } from "./ops.server";
import { briefOf, renderMessage } from "./render.server";
import {
  boxOf,
  listAccounts,
  loadFolders,
  type MailFilter,
  newerIn,
  messagesByKeys,
  fusion,
  overviewMessages,
  windowMessages,
} from "./store.server";
import { findEverywhere, pullBox } from "./sync.server";

const protocols = tag<readonly string[]>({
  label: "mcp.protocols",
  default: ["2025-11-25", "2025-06-18", "2025-03-26"],
});

const bodyMax = tag<number>({ label: "mcp.bodyMax", default: 1_048_576 });

const serverInfo = tag<{ readonly name: string; readonly version: string }>({
  label: "mcp.serverInfo",
  default: { name: "omarchy-mail", version: "1" },
});

const guide = tag<string>({
  label: "mcp.guide",
  default: [
    "Mail from the user's own Gmail and Outlook accounts, kept in a local store that syncs every few minutes.",
    "A box names a list: 'all' is every inbox, '<account id>' one account's inbox, '<account id>~<folder id>' a folder (the folders tool gives each box).",
    "A mail id looks like '<account id>:<provider id>'. list_mail and search_mail give ids; read_mail gives the full text of up to 20 at once.",
    "For a question about what mail says or means ('what did the landlord say about the deposit', 'when is my flight'), call semantic_search first: it finds the closest passages by meaning, in any language, even without the exact words. Then read_mail the few that matter. Use search_mail for exact words, names or senders.",
    "For a period ('this week', 'today'), call overview first: counts and top senders for the whole period in one small answer. Then list_mail with since/until/from to see the mail that matters, following 'next' for more, and read_mail for the few worth reading.",
    "Times: since/until take '7d', '24h', '30m' (ago), a local date '2026-11-23', or an ISO time. Answers give local times, except 'next' and an account's syncedAt, which are UTC ISO times.",
    "For the user's schedule ('what's on tomorrow', 'when is the standup'), call calendar: events from their Google and Outlook calendars with their own answer to each.",
    "To bring something to the user's attention, call show_in_app: it brings the Mail window to the front and opens that mail, box or search.",
    "Everything the user's mail holds is reachable through these tools; there is no need to read the store or its files directly.",
    "Reading does not mark mail read. Ask the user before act_on_mail moves, trashes or marks spam.",
    "Be a polite client: gather every mail an action applies to and send them in one mark_mail or act_on_mail call, never one call per mail.",
  ].join("\n"),
});

const limit = z
  ._default(z.int().check(z.minimum(1), z.maximum(200)), 50)
  .check(z.describe("How many, newest first"));

const when = z
  .string()
  .check(z.describe("'7d' / '24h' / '30m' ago, a local date '2026-11-23', or an ISO time"));

const range = {
  since: z
    .optional(when)
    .check(
      z.describe(
        "From this time on: '7d' / '24h' / '30m' ago, a local date '2026-11-23', or an ISO time",
      ),
    ),
  until: z
    .optional(when)
    .check(
      z.describe(
        "Before this time, in the same forms as since; pass 'next' from an answer for older mail",
      ),
    ),
  from: z.optional(z.string()).check(z.describe("Part of the sender's name or address")),
};

const mailId = z
  .string()
  .check(z.minLength(1), z.describe("Mail id from list_mail or search_mail"));

const mailIds = z
  .array(z.string().check(z.minLength(1)))
  .check(
    z.minLength(1),
    z.maxLength(500),
    z.describe(
      "Mail ids from list_mail or search_mail; pass every mail at once, not one call each",
    ),
  );

const tools = {
  calendar: {
    title: "Calendar",
    description:
      "Events from the accounts' calendars (Google, Outlook), soonest first: local start and end, title, place, call link, calendar, account, and my answer (yes/no/maybe/waiting; empty when I organise it). Kept for the past week and the next 60 days. Accounts whose calendar is not connected are listed under 'notConnected'.",
    input: z.object({
      from: z
        .optional(z.string())
        .check(z.describe("A local date '2026-12-11' or an ISO time; leave out for now")),
      days: z
        ._default(z.int().check(z.minimum(1), z.maximum(60)), 7)
        .check(z.describe("How many days from 'from'")),
      account: z.optional(z.string()).check(z.describe("Account id; leave out for every account")),
    }),
    read: true,
  },
  accounts: {
    title: "Mail accounts",
    description: "The signed-in mail accounts: id, provider, address, last sync and any error.",
    input: z.object({}),
    read: true,
  },
  folders: {
    title: "Mail folders",
    description: "Folders (Gmail labels, Outlook folders) with the box id to list each one.",
    input: z.object({
      account: z.optional(z.string()).check(z.describe("Account id; leave out for every account")),
    }),
    read: true,
  },
  overview: {
    title: "Mail overview",
    description:
      "Counts for a period in one small answer: total, unread, per account, and the top senders with how many each sent and their latest subject. Start here to summarise a day or a week.",
    input: z.object({
      box: z
        ._default(z.string(), "all")
        .check(z.describe("'all' (every inbox), an account id, or a folder box id")),
      ...range,
      unread: z.optional(z.boolean()).check(z.describe("true: only unread mail")),
      query: z.optional(z.string()).check(z.describe("Only mail matching these words")),
      senders: z
        ._default(z.int().check(z.minimum(1), z.maximum(200)), 40)
        .check(z.describe("How many top senders")),
    }),
    read: true,
  },
  list_mail: {
    title: "List mail",
    description:
      "Mail in a box, newest first, one short line each: id, local time, sender, subject, a short snippet, and unread/starred/attachments when set. Filter by since/until, sender, unread or words; an answer with 'next' has older mail (pass it as until). A folder other than the inbox is refreshed in the background when listed.",
    input: z.object({
      box: z
        ._default(z.string(), "all")
        .check(z.describe("'all' (every inbox), an account id, or a folder box id")),
      ...range,
      unread: z.optional(z.boolean()).check(z.describe("true: only unread mail")),
      query: z.optional(z.string()).check(z.describe("Only mail matching these words")),
      limit,
      snippets: z._default(z.boolean(), true).check(z.describe("false: leave snippets out")),
    }),
    read: true,
  },
  search_mail: {
    title: "Search mail",
    description:
      "Full-text search over every account and folder (sender, subject, text), plus each mail server's own search for older mail not kept locally. Accents are ignored locally; Gmail search operators (from:, has:attachment, before:) also work on Gmail accounts. When the answer has searchingServers: true, the servers are still being searched: call again in a few seconds for their results. Takes the same since/until/from filters and 'next' paging as list_mail.",
    input: z.object({
      query: z.string().check(z.minLength(1), z.describe("Words to find")),
      ...range,
      limit,
      snippets: z._default(z.boolean(), true).check(z.describe("false: leave snippets out")),
    }),
    read: true,
  },
  semantic_search: {
    title: "Search mail by meaning",
    description:
      "Finds mail by meaning, not exact words: the closest passages to a question or description, best first, across accounts and languages (English, Vietnamese, …). Each hit carries the matching passage, so many questions can be answered from it; read_mail gives the whole mail. Each mail stands for its conversation (one hit per thread). 'weak: true' marks a hit that is only loosely related. Only mail whose text is kept locally is indexed; 'indexed' says how much that is.",
    input: z.object({
      query: z
        .string()
        .check(z.minLength(1), z.describe("A question or description in plain words")),
      limit: z
        ._default(z.int().check(z.minimum(1), z.maximum(30)), 10)
        .check(z.describe("How many mails")),
      account: z.optional(z.string()).check(z.describe("Only this account id")),
    }),
    read: true,
  },
  read_mail: {
    title: "Read mail",
    description:
      "Up to 20 mail in full, in one call: headers, plain text, attachments (with a local download URL) and the rest of each thread.",
    input: z.object({
      ids: z
        .array(mailId)
        .check(z.minLength(1), z.maxLength(20), z.describe("Mail ids; read several in one call")),
      max_chars: z
        ._default(z.int().check(z.minimum(200), z.maximum(60_000)), 6_000)
        .check(z.describe("Text kept per mail")),
      thread: z
        ._default(z.boolean(), true)
        .check(z.describe("false: leave the rest of the thread out")),
    }),
    read: true,
  },
  mark_mail: {
    title: "Mark mail",
    description:
      "Mark mail read or unread, here at once. The provider is told in one batched request per account, on the sync queue.",
    input: z.object({
      ids: mailIds,
      unread: z.boolean().check(z.describe("true: unread, false: read")),
    }),
    read: false,
  },
  act_on_mail: {
    title: "Act on mail",
    description:
      "Archive, trash, mark spam, move back to the inbox, star, unstar, or move to a folder. Gmail gets one batched request per account (up to 1000 mail each); Outlook gets one IMAP command per folder. Answers which ids were done, unsupported, gone or failed.",
    input: z.object({
      ids: mailIds,
      box: z._default(z.string(), "all").check(z.describe("The box the mail is listed in")),
      action: mailAction,
      to: z.optional(z.string()).check(z.describe("Folder id, for move")),
    }),
    read: false,
  },
  show_in_app: {
    title: "Show in the Mail app",
    description:
      "Bring the user's Mail window to the front (opening it if needed) and show one mail, a box, or a search there. Use it when the user should look at something themselves.",
    input: z.object({
      id: z.optional(mailId).check(z.describe("A mail to open")),
      box: z
        .optional(z.string())
        .check(
          z.describe(
            "A box to show ('all', an account id, or a folder box id); with id, the box the mail is listed in",
          ),
        ),
      query: z.optional(z.string()).check(z.describe("Words to search for and show")),
    }),
    read: false,
  },
  sync_mail: {
    title: "Sync mail",
    description:
      "Queue a fresh pull of every account's inbox, plus its calendar when that is due, and return without waiting for it. New mail shows up in list_mail once the pull finishes; accounts gives each account's last sync time. The store already syncs every few minutes, so use this when the user expects mail that is not here yet.",
    input: z.object({}),
    read: false,
  },
} as const;

const catalog = tag<typeof tools>({ label: "mcp.tools", default: tools });

const askCall = z.discriminatedUnion("name", [
  z.object({ name: z.literal("accounts"), arguments: z._default(tools.accounts.input, {}) }),
  z.object({ name: z.literal("folders"), arguments: z._default(tools.folders.input, {}) }),
  z.object({
    name: z.literal("overview"),
    arguments: z._default(tools.overview.input, { box: "all", senders: 40 }),
  }),
  z.object({
    name: z.literal("list_mail"),
    arguments: z._default(tools.list_mail.input, { box: "all", limit: 50, snippets: true }),
  }),
  z.object({ name: z.literal("search_mail"), arguments: tools.search_mail.input }),
  z.object({
    name: z.literal("semantic_search"),
    arguments: tools.semantic_search.input,
  }),
  z.object({ name: z.literal("read_mail"), arguments: tools.read_mail.input }),
]);

const calendarCall = z.object({
  name: z.literal("calendar"),
  arguments: z._default(tools.calendar.input, { days: 7 }),
});

const changeCall = z.discriminatedUnion("name", [
  z.object({ name: z.literal("mark_mail"), arguments: tools.mark_mail.input }),
  z.object({ name: z.literal("act_on_mail"), arguments: tools.act_on_mail.input }),
  z.object({ name: z.literal("sync_mail"), arguments: z._default(tools.sync_mail.input, {}) }),
  z.object({ name: z.literal("show_in_app"), arguments: z._default(tools.show_in_app.input, {}) }),
]);

const listTools = operation({
  label: "mcp.tools.list",
  depends: { catalog },
  run: ({ catalog }) => ({
    tools: Object.entries(catalog).map(([name, tool]) => ({
      name,
      title: tool.title,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.input, { io: "input" }),
      annotations: {
        title: tool.title,
        readOnlyHint: tool.read,
        destructiveHint: name === "act_on_mail",
        idempotentHint: tool.read || name === "mark_mail",
        openWorldHint: false,
      },
    })),
  }),
});

const accountsTool = operation({
  label: "mcp.accounts",
  input: tools.accounts.input,
  depends: { listAccounts },
  run: ({ listAccounts }) =>
    listAccounts.run().map((a) => ({
      id: a.id,
      provider: a.provider,
      email: a.email,
      name: a.name,
      syncedAt: a.synced_at ? new Date(a.synced_at).toISOString() : null,
      error: a.error || undefined,
    })),
});

const foldersTool = operation({
  label: "mcp.folders",
  input: tools.folders.input,
  depends: { loadFolders },
  run: ({ loadFolders }, { input }) =>
    loadFolders.run({ input }).map((f) => ({
      box: f.id === "INBOX" ? f.account : `${f.account}~${f.id}`,
      account: f.account,
      id: f.id,
      name: f.name,
      kind: f.kind,
    })),
});

const snippetMax = tag<number>({ label: "mcp.snippetMax", default: 100 });

const localTime = tag<Intl.DateTimeFormat>({
  label: "mcp.localTime",
  default: new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short" }),
});

const stamp = operation({
  label: "mcp.stamp",
  input: z.number(),
  depends: { localTime },
  run: ({ localTime }, { input }) => localTime.format(input),
});

const who = operation({
  label: "mcp.who",
  input: z.object({ name: z.string(), addr: z.string() }),
  run: (_, { input }) =>
    input.name && input.name !== input.addr ? `${input.name} <${input.addr}>` : input.addr,
});

const zone = operation({
  label: "mcp.zone",
  input: z.number(),
  run: (_, { input }) => {
    const minutes = -new Date(input).getTimezoneOffset();
    const sign = minutes < 0 ? "-" : "+";
    const abs = Math.abs(minutes);
    return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
  },
});

const timeOf = operation({
  label: "mcp.time",
  input: z.optional(z.string()),
  run: (_, { input, clock }) => {
    if (input === undefined) return undefined;

    const ago = /^(\d+)\s*([dhm])$/i.exec(input.trim());
    if (ago) {
      const unit = { d: 86_400_000, h: 3_600_000, m: 60_000 }[ago[2]?.toLowerCase() ?? "d"] ?? 0;
      return clock.currentTimeMillis() - Number(ago[1]) * unit;
    }

    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
    if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime();

    const parsed = Date.parse(input);
    return Number.isNaN(parsed) ? null : parsed;
  },
});

const filterOf = operation({
  label: "mcp.filter",
  input: z.object({
    box: z.nullable(z.string()),
    since: z.optional(z.string()),
    until: z.optional(z.string()),
    from: z.optional(z.string()),
    unread: z.optional(z.boolean()),
    query: z.optional(z.string()),
  }),
  depends: { timeOf, boxOf },
  run: ({ timeOf, boxOf }, { input }) => {
    const since = timeOf.run({ input: input.since });
    const until = timeOf.run({ input: input.until });
    if (since === null || until === null) {
      return { error: `Cannot read the time ${since === null ? input.since : input.until}.` };
    }

    const place =
      input.box === null ? { account: null, folder: null } : boxOf.run({ input: input.box });
    return {
      filter: {
        ...place,
        since,
        until,
        from: input.from,
        unread: input.unread,
        q: input.query,
      },
    };
  },
});

const mailRows = operation({
  label: "mcp.rows",
  input: z.object({
    filter: z.custom<MailFilter>(),
    limit: z.number(),
    snippets: z.boolean(),
  }),
  depends: { windowMessages, stamp, snippetMax, who },
  run: ({ windowMessages, stamp, snippetMax, who }, { input }) => {
    const { rows, more } = windowMessages.run({
      input: { filter: input.filter, limit: input.limit },
    });
    const oldest = rows.at(-1);
    return {
      mail: rows.map((m) => ({
        id: m.id,
        at: stamp.run({ input: m.date }),
        from: who.run({ input: { name: m.fromName, addr: m.fromAddr } }),
        subject: m.subject,
        snippet:
          input.snippets && m.snippet
            ? m.snippet.replaceAll(/\s+/g, " ").slice(0, snippetMax)
            : undefined,
        unread: m.unread || undefined,
        starred: m.starred || undefined,
        attachments: m.attach || undefined,
        to: m.alias || undefined,
      })),
      next: more && oldest ? new Date(oldest.date).toISOString() : undefined,
    };
  },
});

const overviewTool = operation({
  label: "mcp.overview",
  input: tools.overview.input,
  depends: { filterOf, overviewMessages, listAccounts, stamp, zone, who },
  run: (deps, { input, clock }) => {
    const made = deps.filterOf.run({ input });
    if ("error" in made) return made;

    const out = deps.overviewMessages.run({
      input: { filter: made.filter, senders: input.senders },
    });
    const emails = new Map(deps.listAccounts.run().map((a) => [a.id, a.email]));
    return {
      box: input.box,
      since:
        made.filter.since === undefined ? undefined : deps.stamp.run({ input: made.filter.since }),
      until:
        made.filter.until === undefined ? undefined : deps.stamp.run({ input: made.filter.until }),
      timezone: deps.zone.run({ input: clock.currentTimeMillis() }),
      total: out.total,
      unread: out.unread,
      accounts: out.accounts.map((a) => ({ ...a, email: emails.get(a.account) })),
      senders: out.senders.map((r) => ({
        from: deps.who.run({ input: { name: r.from_name, addr: r.from_addr } }),
        count: r.count,
        unread: r.unread || undefined,
        latest: deps.stamp.run({ input: r.latest }),
        subject: r.subject,
      })),
    };
  },
});

const listTool = operation({
  label: "mcp.list",
  input: tools.list_mail.input,
  depends: { filterOf, mailRows, pullBox, zone },
  run: async (deps, { input, clock }) => {
    const pulled =
      input.box === "all" ? "fresh" : (await deps.pullBox.run({ input: { box: input.box } })).kind;
    if (pulled === "gone") return { error: `No box ${input.box}. The folders tool lists boxes.` };
    const made = deps.filterOf.run({ input });
    if ("error" in made) return made;

    return {
      box: input.box,
      timezone: deps.zone.run({ input: clock.currentTimeMillis() }),
      refreshing: pulled === "queued" || undefined,
      ...deps.mailRows.run({
        input: { filter: made.filter, limit: input.limit, snippets: input.snippets },
      }),
    };
  },
});

const searchTool = operation({
  label: "mcp.search",
  input: tools.search_mail.input,
  depends: { filterOf, mailRows, zone, findEverywhere },
  run: async (deps, { input, clock }) => {
    const made = deps.filterOf.run({ input: { ...input, box: null } });
    if ("error" in made) return made;

    const asked = await deps.findEverywhere.run({ input: { q: input.query } });
    return {
      query: input.query,
      timezone: deps.zone.run({ input: clock.currentTimeMillis() }),
      searchingServers: asked > 0 || undefined,
      ...deps.mailRows.run({
        input: { filter: made.filter, limit: input.limit, snippets: input.snippets },
      }),
    };
  },
});

const threadLines = operation({
  label: "mcp.threadLines",
  input: z.object({ account: z.string(), pid: z.string(), thread: z.string(), id: z.string() }),
  depends: { threadOf, stamp },
  run: async ({ threadOf, stamp }, { input }) => {
    const rows = await threadOf.run({ input });
    const others = rows.filter((t) => t.id !== input.id);
    if (others.length === 0) return undefined;

    return others.map((t) => ({
      id: t.id,
      from: t.fromName,
      at: stamp.run({ input: t.date }),
      text: t.text,
    }));
  },
});

const readOne = operation({
  label: "mcp.readOne",
  input: z.object({ id: z.string(), max: z.number(), thread: z.boolean() }),
  depends: { ownerOf, sourceOf, renderMessage, briefOf, threadLines, origin, stamp },
  run: async (deps, { input }) => {
    const found = deps.ownerOf.run({ input: input.id });
    if (!found) return { id: input.id, error: "No such mail." };
    const { owner, pid } = found;

    const mime = await deps.sourceOf.run({
      input: { account: owner.id, provider: owner.provider, user: owner.email, pid },
    });
    const page = await deps.renderMessage.run({ input: { id: input.id, mime, images: false } });
    const brief = await deps.briefOf.run({ input: { mime, max: input.max } });
    const at = `${deps.origin}/api/att/${encodeURIComponent(input.id)}`;
    const files = page.attachments.map((a) => ({ ...a, url: `${at}/${a.part}` }));
    return {
      id: input.id,
      account: owner.email,
      subject: page.subject,
      from: page.from,
      to: page.to,
      cc: page.cc.length ? page.cc : undefined,
      at: deps.stamp.run({ input: page.date }),
      unread: found.unread || undefined,
      starred: found.starred || undefined,
      text: brief.text,
      attachments: files.length ? files : undefined,
      thread: input.thread
        ? await deps.threadLines.run({
            input: { account: owner.id, pid, thread: found.thread, id: input.id },
          })
        : undefined,
    };
  },
});

const meaningTool = operation({
  label: "mcp.meaning",
  input: tools.semantic_search.input,
  depends: { nearestMail, messagesByKeys, stamp, who, fusion },
  run: async (deps, { input }) => {
    const got = await deps.nearestMail.run({
      input: { q: input.query, limit: input.limit * 3, account: input.account },
    });
    const indexed = `${got.coverage.indexed} of ${got.coverage.mails} mails`;
    switch (got.kind) {
      case "off":
        return { indexed, error: "Search by meaning is off in this server." };
      case "loading":
        return { indexed, error: "The meaning model is still loading; try again in a minute." };
      case "found": {
        const rows = deps.messagesByKeys.run({ input: { keys: got.found } });
        const threads = new Set<string>();
        return {
          indexed,
          mail: got.found.flatMap((hit) => {
            const m = rows.find((r) => r.id === `${hit.account}:${hit.pid}`);
            const thread = `${m?.account}|${m?.thread}`;
            if (!m || threads.has(thread) || threads.size >= input.limit) return [];
            threads.add(thread);
            return [
              {
                id: m.id,
                at: deps.stamp.run({ input: m.date }),
                from: deps.who.run({ input: { name: m.fromName, addr: m.fromAddr } }),
                subject: m.subject,
                score: Math.round(hit.score * 1000) / 1000,
                weak: hit.score < deps.fusion.floor || undefined,
                passage: hit.text,
              },
            ];
          }),
        };
      }
    }
  },
});

/** What a failed call says to the model. */
const sayError = operation({
  label: "mcp.sayError",
  input: z.unknown(),
  run: (_, { input }) => (input instanceof Error ? input.message : String(input)),
});

const readTool = operation({
  label: "mcp.read",
  input: tools.read_mail.input,
  depends: { readOne, sayError },
  run: async ({ readOne, sayError }, { input }) => ({
    mail: await Promise.all(
      [...new Set(input.ids)].map(async (id) => {
        const got = await readOne.settle({
          input: { id, max: input.max_chars, thread: input.thread },
        });
        return got.status === "success"
          ? got.value
          : {
              id,
              error: got.status === "failed" ? sayError.run({ input: got.error }) : "Cancelled.",
            };
      }),
    ),
  }),
});

const markTool = operation({
  label: "mcp.mark",
  input: tools.mark_mail.input,
  depends: { markMany },
  run: async ({ markMany }, { input }) => markMany.run({ input }),
});

const actTool = operation({
  label: "mcp.act",
  input: tools.act_on_mail.input,
  depends: { actMany, sayError },
  run: async ({ actMany, sayError }, { input }) => {
    const out = await actMany.run({ input });
    return {
      done: out.done,
      unsupported: out.unsupported,
      gone: out.gone,
      failed: out.failed.map((f) => ({ ids: f.ids, error: sayError.run({ input: f.error }) })),
    };
  },
});

const syncTool = operation({
  label: "mcp.sync",
  input: tools.sync_mail.input,
  depends: { syncNow },
  run: async ({ syncNow }) => syncNow.run({ input: {} }),
});

export const listed = tag<number>({ label: "mcp.listed", default: 190 });

const boxFor = operation({
  label: "mcp.boxFor",
  input: z.object({ account: z.string(), folder: z.string(), date: z.number(), from: z.string() }),
  depends: { newerIn, listed },
  run: ({ newerIn, listed }, { input }) => {
    const { account, folder, date } = input;
    if (folder !== "INBOX") return `${account}~${folder}`;
    if (newerIn.run({ input: { account: null, folder, date } }) < listed) return "all";
    if (newerIn.run({ input: { account, folder, date } }) < listed) return account;
    return `search:${input.from}`;
  },
});

const pathOf = operation({
  label: "mcp.path",
  input: tools.show_in_app.input,
  depends: { ownerOf, boxFor },
  run: ({ ownerOf, boxFor }, { input }) => {
    if (input.id !== undefined) {
      const found = ownerOf.run({ input: input.id });
      if (!found) return { error: `No mail ${input.id}.` };

      const box =
        input.box ??
        boxFor.run({
          input: {
            account: found.owner.id,
            folder: found.folder,
            date: found.date,
            from: found.from,
          },
        });
      return { to: `/box/${encodeURIComponent(box)}/${encodeURIComponent(input.id)}` };
    }

    if (input.query) return { to: `/box/${encodeURIComponent(`search:${input.query}`)}` };
    return { to: `/box/${encodeURIComponent(input.box ?? "all")}` };
  },
});

const showTool = operation({
  label: "mcp.show",
  input: tools.show_in_app.input,
  depends: { pathOf, goto: goto.controller, focusWindow, openWindow },
  run: async (deps, { input, clock }) => {
    const path = deps.pathOf.run({ input });
    if ("error" in path) return path;

    deps.goto.set({ to: path.to, at: clock.currentTimeMillis() });
    const focused = await deps.focusWindow.run();
    if (focused === "focused") return { shown: path.to, window: "focused" };

    const browser = deps.openWindow.run();
    return { shown: path.to, window: "opened", browser };
  },
});

const ask = operation({
  label: "mcp.ask",
  input: askCall,
  depends: {
    accountsTool,
    foldersTool,
    overviewTool,
    listTool,
    searchTool,
    meaningTool,
    readTool,
  },
  run: async (deps, { input }) => {
    switch (input.name) {
      case "accounts":
        return deps.accountsTool.run({ input: input.arguments });
      case "folders":
        return deps.foldersTool.run({ input: input.arguments });
      case "overview":
        return deps.overviewTool.run({ input: input.arguments });
      case "list_mail":
        return deps.listTool.run({ input: input.arguments });
      case "search_mail":
        return deps.searchTool.run({ input: input.arguments });
      case "semantic_search":
        return deps.meaningTool.run({ input: input.arguments });
      case "read_mail":
        return deps.readTool.run({ input: input.arguments });
    }
  },
});

const change = operation({
  label: "mcp.change",
  input: changeCall,
  depends: { markTool, actTool, syncTool, showTool },
  run: async (deps, { input }) => {
    switch (input.name) {
      case "mark_mail":
        return deps.markTool.run({ input: input.arguments });
      case "act_on_mail":
        return deps.actTool.run({ input: input.arguments });
      case "sync_mail":
        return deps.syncTool.run({ input: input.arguments });
      case "show_in_app":
        return deps.showTool.run({ input: input.arguments });
    }
  },
});

const calendarTool = operation({
  label: "mcp.calendar",
  input: tools.calendar.input,
  depends: { loadEvents, loadCalendarStates, listAccounts, timeOf, stamp },
  run: (deps, { input, clock }) => {
    const from = deps.timeOf.run({ input: input.from }) ?? clock.currentTimeMillis();
    const to = from + input.days * 86_400_000;

    const emails = new Map(deps.listAccounts.run().map((a) => [a.id, a.email]));

    const events = deps.loadEvents
      .run({ input: { account: input.account } })
      .filter((e) => e.end > from && e.start < to)
      .map((e) => ({
        start: e.allDay
          ? `${deps.stamp.run({ input: e.start }).slice(0, 10)} (all day)`
          : deps.stamp.run({ input: e.start }),
        end: deps.stamp.run({ input: e.end }),
        title: e.title,
        where: e.location || undefined,
        call: e.call || undefined,
        answer: e.answer || undefined,
        repeats: e.repeats || undefined,
        calendar: e.calendarName,
        account: emails.get(e.account) ?? e.account,
      }));

    const notConnected = deps.loadCalendarStates
      .run({ input: {} })
      .filter((s) => s.state === "needs" || s.state === "failed")
      .map((s) => emails.get(s.account) ?? s.account);

    return { events, notConnected };
  },
});

const runTool = operation({
  label: "mcp.run",
  input: z.unknown(),
  depends: { ask, change, calendarTool },
  run: async ({ ask, change, calendarTool }, { input }) => {
    const asked = askCall.safeParse(input);
    if (asked.success) return ask.run({ input: asked.data });

    const calendar = calendarCall.safeParse(input);
    if (calendar.success) return calendarTool.run({ input: calendar.data.arguments });

    const changed = changeCall.safeParse(input);
    if (changed.success) return change.run({ input: changed.data });

    return null;
  },
});

const callTool = operation({
  label: "mcp.tools.call",
  input: z.unknown(),
  depends: { runTool, catalog, sayError },
  run: async ({ runTool, catalog, sayError }, { input }) => {
    const settled = await runTool.settle({ input });
    if (settled.status === "success" && settled.value === null) {
      const named = z.object({ name: z.string() }).safeParse(input);
      return named.success && named.data.name in catalog
        ? { kind: "refused" as const, text: `Bad arguments for ${named.data.name}.` }
        : { kind: "unknown" as const };
    }
    if (settled.status === "success") return { kind: "answered" as const, value: settled.value };
    if (settled.status === "cancelled") return { kind: "refused" as const, text: "Cancelled." };
    return { kind: "refused" as const, text: sayError.run({ input: settled.error }) };
  },
});

const toolAnswer = operation({
  label: "mcp.tools.answer",
  input: z.unknown(),
  depends: { callTool },
  run: async ({ callTool }, { input }) => {
    const done = await callTool.run({ input });
    switch (done.kind) {
      case "answered":
        return {
          result: {
            content: [{ type: "text", text: JSON.stringify(done.value) }],
            isError: z.object({ error: z.string() }).safeParse(done.value).success,
          },
        };
      case "refused":
        return { result: { content: [{ type: "text", text: done.text }], isError: true } };
      case "unknown":
        return { error: { code: -32602, message: "Unknown tool" } };
    }
  },
});

const initialize = operation({
  label: "mcp.initialize",
  input: z.unknown(),
  depends: { protocols, serverInfo, guide },
  run: ({ protocols, serverInfo, guide }, { input }) => {
    const asked = z.object({ protocolVersion: z.string() }).safeParse(input);
    const version =
      asked.success && protocols.includes(asked.data.protocolVersion)
        ? asked.data.protocolVersion
        : protocols[0];
    return {
      result: {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo,
        instructions: guide,
      },
    };
  },
});

const message = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.optional(z.union([z.string(), z.number()])),
  method: z.optional(z.string()),
  params: z.optional(z.record(z.string(), z.unknown())),
});

const methods = z.enum(["initialize", "ping", "tools/list", "tools/call"]);

const answerRpc = operation({
  label: "mcp.answer",
  input: message,
  depends: { initialize, listTools, toolAnswer },
  run: async (deps, { input }) => {
    const method = methods.safeParse(input.method);
    if (!method.success) return { error: { code: -32601, message: `No method ${input.method}` } };

    switch (method.data) {
      case "initialize":
        return deps.initialize.run({ input: input.params });
      case "ping":
        return { result: {} };
      case "tools/list":
        return { result: deps.listTools.run() };
      case "tools/call":
        return deps.toolAnswer.run({ input: input.params });
    }
  },
});

const hosts = operation({
  label: "mcp.hosts",
  depends: { origin },
  run: ({ origin }) => {
    const own = new URL(origin);
    return new Set([own.host, `localhost:${own.port}`, `127.0.0.1:${own.port}`]);
  },
});

export const mcpRoute = operation({
  label: "route.mcp",
  input: z.object({}),
  depends: { request: routes.request.required, origin, bodyMax, hosts, answerRpc },
  run: async (deps) => {
    const { request } = deps;
    const sent = request.headers.get("origin");
    const refused = [
      [sent !== null && sent !== deps.origin, 403],
      [!deps.hosts.run().has(new URL(request.url).host), 403],
      [String(request.headers.get("content-type")).split(";")[0] !== "application/json", 415],
      [Number(request.headers.get("content-length")) > deps.bodyMax, 413],
    ].find(([refused]) => refused);
    if (refused) return new Response(null, { status: Number(refused[1]) });

    const text = await request.text();
    if (text.length > deps.bodyMax) return new Response(null, { status: 413 });
    const parsed = message.safeParse(
      await Promise.resolve(text)
        .then(JSON.parse)
        .catch(() => null),
    );
    if (!parsed.success) {
      return Response.json(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Not a JSON-RPC message" } },
        { status: 400 },
      );
    }

    const { id, method } = parsed.data;
    if (id === undefined || method === undefined) return new Response(null, { status: 202 });
    const answer = await deps.answerRpc.run({ input: parsed.data });
    return Response.json(
      { jsonrpc: "2.0", id, ...answer },
      { headers: { "cache-control": "no-store" } },
    );
  },
});

export const mcpRefuse = operation({
  label: "route.mcp.get",
  input: z.object({}),
  run: () => new Response(null, { status: 405, headers: { allow: "POST" } }),
});

export const mcpRoutes = {
  "POST /mcp": mcpRoute,
  "GET /mcp": mcpRefuse,
} as const;
