import { afterEach, expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { mail } from "@/mail";
import { listed } from "@/mail/mcp.server";

import { boot, origin, until } from "./support/mail-world";

const closers: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const answer = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]),
  result: z.optional(z.record(z.string(), z.unknown())),
  error: z.optional(z.object({ code: z.number(), message: z.string() })),
});

const toolResult = z.object({
  content: z.array(z.object({ type: z.literal("text"), text: z.string() })),
  isError: z.boolean(),
});

async function client(options: Parameters<typeof boot>[0] = {}) {
  const w = await boot(options);
  closers.push(w.close);
  let next = 0;

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    w.get("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const rpc = async (method: string, params?: unknown) =>
    answer.parse(await (await post({ jsonrpc: "2.0", id: ++next, method, params })).json());
  const tool = async (name: string, args?: unknown) => {
    const out = toolResult.parse((await rpc("tools/call", { name, arguments: args })).result);
    const text = out.content[0]?.text ?? "";
    return { isError: out.isError, text, json: (): unknown => JSON.parse(text) };
  };
  const poll = async <T>(read: () => Promise<T>, ok: (value: T) => boolean) => {
    for (let at = 0; at < 300; at++) {
      const value = await read();
      if (ok(value)) return value;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("timed out");
  };
  return { ...w, post, rpc, tool, poll };
}

test("mcp: handshake, tool list, ping; notifications and bad requests", async () => {
  const c = await client();

  const hello = await c.rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "t", version: "1" },
  });
  expect(hello.result).toMatchObject({
    protocolVersion: "2025-06-18",
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: "omarchy-mail" },
  });
  expect((await c.rpc("initialize", { protocolVersion: "1999-01-01" })).result).toMatchObject({
    protocolVersion: "2025-11-25",
  });
  expect((await c.post({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
  expect((await c.rpc("ping")).result).toEqual({});
  expect((await c.rpc("resources/list")).error?.code).toBe(-32601);

  const listed = z
    .object({
      tools: z.array(
        z.object({
          name: z.string(),
          inputSchema: z.object({ type: z.literal("object") }),
          annotations: z.object({ readOnlyHint: z.boolean() }),
        }),
      ),
    })
    .parse((await c.rpc("tools/list")).result);
  expect(listed.tools.map((t) => t.name)).toEqual([
    "calendar",
    "accounts",
    "folders",
    "overview",
    "list_mail",
    "search_mail",
    "semantic_search",
    "read_mail",
    "mark_mail",
    "act_on_mail",
    "show_in_app",
    "sync_mail",
  ]);
  expect(listed.tools.find((t) => t.name === "act_on_mail")?.annotations.readOnlyHint).toBe(false);

  expect((await c.rpc("tools/call", { name: "nope" })).error?.code).toBe(-32602);
  const refused = await c.tool("read_mail", {});
  expect(refused.isError).toBe(true);

  expect((await c.post("{not json")).status).toBe(400);
  expect((await c.post({ hello: 1 }, { "content-type": "text/plain" })).status).toBe(415);
  expect(
    (await c.post({ jsonrpc: "2.0", id: 1, method: "ping" }, { origin: "https://evil.example" }))
      .status,
  ).toBe(403);
  expect((await c.post({ jsonrpc: "2.0", id: 1, method: "ping" }, { origin })).status).toBe(200);
  expect(
    (await c.post({ jsonrpc: "2.0", id: 1, method: "ping" }, { "content-length": "9999999" }))
      .status,
  ).toBe(413);
  expect((await c.get("/mcp")).status).toBe(405);
});

const mailList = z.object({
  refreshing: z.optional(z.boolean()),
  next: z.optional(z.string()),
  mail: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      from: z.string(),
      subject: z.string(),
      unread: z.optional(z.literal(true)),
    }),
  ),
});

async function gmail(options: Parameters<typeof boot>[0] = {}) {
  const c = await client(options);
  expect((await c.tool("accounts")).json()).toEqual([]);
  await c.signIn("google");

  const accounts = z.array(
    z.object({ id: z.string(), email: z.string(), syncedAt: z.nullable(z.string()) }),
  );
  const listed = await c.poll(
    async () => accounts.parse((await c.tool("accounts")).json()),
    (list) => list.length === 1,
  );
  const inbox = async (args: unknown = {}) =>
    mailList.parse((await c.tool("list_mail", args)).json());
  const rows = (await c.poll(inbox, (box) => box.mail.length === 2)).mail;
  const id = (pid: string) => rows.find((r) => r.id.endsWith(`:${pid}`))?.id ?? "";
  return { ...c, gid: listed[0]?.id ?? "", rows, inbox, id };
}

test("mcp: accounts, folders, list, search, read and sync over the tools", async () => {
  const c = await gmail();
  const { gid, inbox } = c;
  expect((await inbox({ box: "all", limit: 1 })).mail).toHaveLength(1);

  const folders = z
    .array(z.object({ box: z.string(), kind: z.string() }))
    .parse((await c.tool("folders", { account: gid })).json());
  expect(folders.map((f) => f.box)).toContain(`${gid}~SENT`);
  expect(folders.find((f) => f.kind === "inbox")?.box).toBe(gid);
  expect((await inbox({ box: `${gid}~SENT` })).refreshing).toBe(true);
  expect((await inbox({ box: gid })).refreshing).toBe(undefined);
  const missing = await c.tool("list_mail", { box: "nobody~SENT" });
  expect(missing.isError).toBe(true);

  const m1 = c.id("m1");
  const read = z
    .object({
      mail: z.array(
        z.object({
          id: z.string(),
          subject: z.optional(z.string()),
          text: z.optional(z.string()),
          error: z.optional(z.string()),
          attachments: z.optional(z.array(z.object({ name: z.string(), url: z.string() }))),
        }),
      ),
    })
    .parse((await c.tool("read_mail", { ids: [m1, `${gid}:nope`] })).json());
  const [one, gone] = read.mail;
  expect(one?.subject).toBe("Hello there");
  expect(one?.text).toContain("Hi there");
  expect(one?.attachments?.[0]).toEqual({
    name: "notes.txt",
    url: `${origin}/api/att/${encodeURIComponent(m1)}/1`,
  });
  expect(gone).toEqual({ id: `${gid}:nope`, error: "No such mail." });

  const found = mailList.parse((await c.tool("search_mail", { query: "subject" })).json());
  expect(found.mail.length).toBeGreaterThan(0);

  expect((await c.tool("sync_mail")).json()).toEqual({ accounts: 1 });
});

test("mcp: a period: overview, since and until, sender, paging, several reads at once", async () => {
  const c = await gmail();
  const { inbox } = c;
  const m1 = c.id("m1");
  const m2 = c.id("m2");

  const overview = z
    .object({
      total: z.number(),
      unread: z.number(),
      timezone: z.string(),
      accounts: z.array(z.object({ count: z.number(), email: z.string() })),
      senders: z.array(z.object({ from: z.string(), count: z.number(), subject: z.string() })),
    })
    .parse((await c.tool("overview", { since: "2026-11-19" })).json());
  expect(overview.total).toBe(2);
  expect(overview.accounts).toEqual([expect.objectContaining({ count: 2 })]);
  expect(overview.senders.map((r) => r.from).sort()).toEqual([
    "Ann Lee <ann@example.org>",
    "bo@example.org",
  ]);
  expect(overview.timezone).toMatch(/^[+-]\d{2}:\d{2}$/);
  expect((await c.tool("overview", { since: "1m" })).json()).toMatchObject({ total: 0 });
  expect((await c.tool("overview", { from: "ann", until: "100000d" })).json()).toMatchObject({
    total: 0,
  });

  const between = "2026-11-20T00:00:01.500Z";
  expect((await inbox({ since: between })).mail.map((m) => m.id)).toEqual([m2]);
  expect((await inbox({ until: between })).mail.map((m) => m.id)).toEqual([m1]);
  expect((await inbox({ from: "ann" })).mail.map((m) => m.id)).toEqual([m1]);
  expect((await inbox({ query: "subject m2" })).mail.map((m) => m.id)).toEqual([m2]);

  const first = await inbox({ limit: 1 });
  expect(first.mail.map((m) => m.id)).toEqual([m2]);
  const rest = await inbox({ limit: 1, until: first.next });
  expect(rest.mail.map((m) => m.id)).toEqual([m1]);
  expect(rest.next).toBe(undefined);

  const bad = await c.tool("list_mail", { since: "sometime" });
  expect(bad.isError).toBe(true);
  expect(bad.text).toContain("sometime");
  expect((await c.tool("search_mail", { query: "subject", until: "never" })).isError).toBe(true);
  expect((await c.tool("overview", { until: "never" })).isError).toBe(true);

  const short = z
    .object({
      mail: z.array(
        z.object({ id: z.string(), text: z.string(), thread: z.optional(z.unknown()) }),
      ),
    })
    .parse(
      (await c.tool("read_mail", { ids: [m1, m2, m1], max_chars: 200, thread: false })).json(),
    );
  expect(short.mail.map((m) => m.id)).toEqual([m1, m2]);
  expect(short.mail.every((m) => m.text.length <= 200 && m.thread === undefined)).toBe(true);
});

test("mcp: mark and act take many ids, and Gmail gets one batched request for them", async () => {
  const c = await gmail();
  const { gid, inbox } = c;
  const m1 = c.id("m1");
  const m2 = c.id("m2");
  const nope = `${gid}:nope`;
  const before = (await c.batches()).length;
  expect((await c.tool("mark_mail", { ids: [m1, m2, nope], unread: true })).json()).toEqual({
    marked: [m1, m2],
    gone: [nope],
  });
  expect((await inbox({ unread: true })).mail).toHaveLength(2);
  const marks = await c.poll(
    async () => (await c.batches()).slice(before),
    (sent) => sent.length > 0,
  );
  expect(marks).toEqual([{ ids: ["m1", "m2"], addLabelIds: ["UNREAD"], removeLabelIds: [] }]);

  expect((await c.tool("act_on_mail", { ids: [m1, m2, nope], action: "star" })).json()).toEqual({
    done: [m1, m2],
    unsupported: [],
    gone: [nope],
    failed: [],
  });
  expect((await c.batches()).at(-1)).toEqual({
    ids: ["m1", "m2"],
    addLabelIds: ["STARRED"],
    removeLabelIds: [],
  });

  c.world.broken = "down";
  const failed = z
    .object({ done: z.array(z.string()), failed: z.array(z.object({ ids: z.array(z.string()) })) })
    .parse((await c.tool("act_on_mail", { ids: [m1], action: "archive" })).json());
  expect(failed.done).toEqual([]);
  expect(failed.failed[0]?.ids).toEqual([m1]);
  c.world.broken = "none";
});

test("mcp: Outlook gets one IMAP command per folder; what it cannot do is unsupported", async () => {
  const c = await client();
  await c.signIn("microsoft");
  const rows = await c.poll(
    async () =>
      z
        .object({ mail: z.array(z.object({ id: z.string() })) })
        .parse((await c.tool("list_mail")).json()).mail,
    (mail) => mail.length === 2,
  );
  const ids = rows.map((r) => r.id);

  expect((await c.tool("act_on_mail", { ids, action: "trash" })).json()).toEqual({
    done: [],
    unsupported: ids,
    gone: [],
    failed: [],
  });
  expect((await c.tool("act_on_mail", { ids, action: "star" })).json()).toMatchObject({
    done: ids,
  });
  expect(c.world.imap.filter((step) => step.startsWith("flagged"))).toEqual(["flagged:12,11:true"]);
});

test("mcp: show_in_app brings the window forward and tells the app where to go", async () => {
  const c = await gmail();
  const m1 = c.id("m1");
  const asked = c.tab.resolve(mail.board.goto);
  asked.watch(() => undefined);

  c.world.window = true;
  expect((await c.tool("show_in_app", { id: m1 })).json()).toEqual({
    shown: `/box/all/${encodeURIComponent(m1)}`,
    window: "focused",
  });
  expect(c.world.commands).toContain("hyprctl dispatch focuswindow address:0xabc");
  await until(() => asked.get().to === `/box/all/${encodeURIComponent(m1)}`);

  c.world.window = false;
  expect((await c.tool("show_in_app", { query: "quarterly plan" })).json()).toEqual({
    shown: `/box/${encodeURIComponent("search:quarterly plan")}`,
    window: "opened",
    browser: "chromium",
  });
  expect(c.world.commands).toContain(`spawn chromium --app=${origin}/`);
  expect((await c.tool("show_in_app", { box: c.gid })).json()).toMatchObject({
    shown: `/box/${c.gid}`,
  });
  expect((await c.tool("show_in_app", {})).json()).toMatchObject({ shown: "/box/all" });
  expect((await c.tool("show_in_app", { id: `${c.gid}:nope` })).isError).toBe(true);
});

test("mcp: show_in_app opens a mail in a list that holds it", async () => {
  const c = await gmail();
  const m1 = c.id("m1");
  c.world.window = true;
  expect((await c.tool("show_in_app", { id: m1 })).json()).toMatchObject({
    shown: `/box/all/${encodeURIComponent(m1)}`,
  });

  const sent = `${c.gid}~SENT`;
  const rows = await c.poll(
    async () => c.inbox({ box: sent }),
    (box) => box.mail.length === 1,
  );
  const m6 = rows.mail[0]?.id ?? "";
  expect((await c.tool("show_in_app", { id: m6 })).json()).toMatchObject({
    shown: `/box/${encodeURIComponent(sent)}/${encodeURIComponent(m6)}`,
  });
  expect((await c.tool("show_in_app", { id: m1, box: c.gid })).json()).toMatchObject({
    shown: `/box/${c.gid}/${encodeURIComponent(m1)}`,
  });
});

test("mcp: an old mail beyond the loaded list is shown among its sender's mail", async () => {
  const c = await gmail({ tags: [listed(1)] });
  c.world.window = true;
  expect((await c.tool("show_in_app", { id: c.id("m2") })).json()).toMatchObject({
    shown: `/box/all/${encodeURIComponent(c.id("m2"))}`,
  });
  expect((await c.tool("show_in_app", { id: c.id("m1") })).json()).toMatchObject({
    shown: `/box/${encodeURIComponent("search:ann@example.org")}/${encodeURIComponent(c.id("m1"))}`,
  });
});

test("mcp: semantic search finds mail by meaning with its passage; loading and off say so", async () => {
  const c = await gmail();
  const hit = z.object({
    indexed: z.string(),
    mail: z.optional(
      z.array(
        z.object({
          id: z.string(),
          at: z.string(),
          from: z.string(),
          subject: z.string(),
          score: z.number(),
          passage: z.string(),
        }),
      ),
    ),
    error: z.optional(z.string()),
  });
  const ask = async (query: string) =>
    hit.parse((await c.tool("semantic_search", { query })).json());

  const found = await c.poll(
    () => ask("greetings"),
    (a) => a.indexed === "2 of 2 mails",
  );
  expect(found.mail?.[0]).toMatchObject({ id: c.id("m1"), subject: "Subject m1" });
  expect(found.mail?.[0]?.passage).toContain("Hi there");

  c.world.embedReady = false;
  expect((await ask("greetings")).error).toMatch(/still loading/);

  const off = await client({ embed: "off" });
  expect(hit.parse((await off.tool("semantic_search", { query: "x" })).json())).toEqual({
    indexed: "0 of 0 mails",
    error: "Search by meaning is off in this server.",
  });
});

test("mcp: calendar lists events across accounts and names the ones not connected", async () => {
  const c = await client();
  await c.signIn("google");
  const calendar = z.object({
    events: z.array(
      z.object({
        start: z.string(),
        title: z.string(),
        account: z.string(),
        call: z.optional(z.string()),
      }),
    ),
    notConnected: z.array(z.string()),
  });
  const read = async (args: unknown) => calendar.parse((await c.tool("calendar", args)).json());
  const all = { from: "2026-12-10", days: 30 };

  const google = await c.poll(
    () => read(all),
    (v) => v.events.length > 0,
  );
  expect(google.events.map((e) => e.title)).toEqual(["Planning", "Retro", "Focus"]);
  expect(google.events[0]?.call).toBe("https://meet.google.com/abc-defg-hij");
  expect(google.events[1]?.start).toContain("(all day)");

  c.world.calendar = "denied";
  await c.signIn("microsoft");
  const later = await c.poll(
    () => read(all),
    (v) => v.notConnected.length > 0,
  );
  expect(later.notConnected).toHaveLength(1);
  expect((await read({ from: "2026-12-12", days: 1 })).events.map((e) => e.title)).toEqual([
    "Retro",
    "Focus",
  ]);
});
