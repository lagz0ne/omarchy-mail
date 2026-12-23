import { data, remoteData, rpc } from "@tinkered/core";
import { z } from "zod/mini";

export const provider = z.enum(["google", "microsoft", "gmail"]);
export type Provider = z.infer<typeof provider>;

const account = z.object({
  id: z.string(),
  provider,
  email: z.string(),
  name: z.string(),
  syncedAt: z.number(),
  error: z.string(),
  hue: z.number(),
  label: z.string(),
});

export type Account = z.infer<typeof account>;

const row = z.object({
  box: z.string(),
  id: z.string(),
  account: z.string(),
  thread: z.string(),
  fromName: z.string(),
  fromAddr: z.string(),
  subject: z.string(),
  snippet: z.string(),
  date: z.number(),
  unread: z.boolean(),
  starred: z.boolean(),
  attach: z.boolean(),
  alias: z.string(),
});

export type Row = z.infer<typeof row>;

export const accounts = data({
  label: "mail.accounts",
  mode: "keyed",
  parse: account,
  key: (a) => ({ id: a.id }),
});

export const messages = data({
  label: "mail.messages",
  mode: "keyed",
  parse: row,
  key: (m) => ({ box: m.box, id: m.id }),
});

export const folderKind = z.enum([
  "inbox",
  "starred",
  "important",
  "sent",
  "drafts",
  "spam",
  "trash",
  "archive",
  "label",
]);

const folderRow = z.object({
  account: z.string(),
  id: z.string(),
  name: z.string(),
  kind: folderKind,
  unread: z.number(),
  total: z.number(),
  shown: z.boolean(),
});

export type FolderRow = z.infer<typeof folderRow>;

export const folders = data({
  label: "mail.folders",
  mode: "keyed",
  parse: folderRow,
  key: (f) => ({ account: f.account, id: f.id }),
});

export const trusted = data({
  label: "mail.trusted",
  mode: "keyed",
  parse: z.object({ domain: z.string(), at: z.number() }),
  key: (t) => ({ domain: t.domain }),
});

export const prefs = data({
  label: "mail.prefs",
  mode: "keyed",
  parse: z.object({ key: z.string(), value: z.string() }),
  key: (p) => ({ key: p.key }),
});

export const searches = data({
  label: "mail.searches",
  mode: "keyed",
  parse: z.object({
    q: z.string(),
    account: z.string(),
    state: z.enum(["searching", "done", "failed"]),
    found: z.number(),
    at: z.number(),
  }),
  key: (s) => ({ q: s.q, account: s.account }),
});

export const pages = data({
  label: "mail.pages",
  mode: "keyed",
  parse: z.object({
    box: z.string(),
    depth: z.number(),
    state: z.enum(["idle", "fetching", "end"]),
  }),
  key: (p) => ({ box: p.box }),
});

export const routeKind = z.enum(["link", "signin", "code"]);

export type RouteKind = z.infer<typeof routeKind>;

const targetRow = z.object({
  id: z.string(),
  browser: z.string(),
  profile: z.string(),
  email: z.string(),
});

export type Target = z.infer<typeof targetRow>;

export const targets = data({
  label: "mail.targets",
  mode: "keyed",
  parse: targetRow,
  key: (t) => ({ id: t.id }),
});

const routeRow = z.object({
  id: z.string(),
  kind: routeKind,
  who: z.string(),
  host: z.string(),
  target: z.string(),
  at: z.number(),
  used: z.number(),
  hits: z.number(),
});

export type Route = z.infer<typeof routeRow>;

export const routes = data({
  label: "mail.routes",
  mode: "keyed",
  parse: routeRow,
  key: (r) => ({ id: r.id }),
});

export const recipeShape = z.object({
  id: z.string().check(z.trim(), z.minLength(1), z.maxLength(80), z.regex(/^[\w.-]+$/)),
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
  kind: z.enum(["code", "link", "none"]),
  from: z
    .array(z.string().check(z.trim(), z.toLowerCase(), z.minLength(1)))
    .check(z.minLength(1), z.maxLength(20)),
  subject: z._default(z.string().check(z.trim(), z.maxLength(120)), ""),
  host: z._default(
    z.array(z.string().check(z.trim(), z.toLowerCase(), z.minLength(1))).check(z.maxLength(20)),
    [],
  ),
  text: z._default(z.string().check(z.trim(), z.maxLength(80)), ""),
  after: z._default(z.string().check(z.trim(), z.maxLength(80)), ""),
  pattern: z._default(z.string().check(z.maxLength(200)), ""),
});

export type Recipe = z.infer<typeof recipeShape>;

export const recipes = data({
  label: "mail.recipes",
  mode: "keyed",
  parse: z.extend(recipeShape, { source: z.enum(["builtin", "mine"]), at: z.number() }),
  key: (r) => ({ id: r.id }),
});

const eventRow = z.object({
  account: z.string(),
  id: z.string(),
  calendar: z.string(),
  calendarName: z.string(),
  color: z.string(),
  uid: z.string(),
  title: z.string(),
  start: z.number(),
  end: z.number(),
  allDay: z.boolean(),
  location: z.string(),
  call: z.string(),
  answer: z.enum(["yes", "no", "maybe", "waiting", ""]),
  organizer: z.string(),
  repeats: z.boolean(),
  mine: z.boolean(),
});

export type EventRow = z.infer<typeof eventRow>;

export const events = data({
  label: "mail.events",
  mode: "keyed",
  parse: eventRow,
  key: (e) => ({ account: e.account, id: e.id }),
});

export const calendarState = z.enum(["ok", "needs", "failed", "off"]);

const calendarStateRow = z.object({
  account: z.string(),
  state: calendarState,
  error: z.string(),
  at: z.number(),
});

export type CalendarStateRow = z.infer<typeof calendarStateRow>;

export const calendarStates = data({
  label: "mail.calendarStates",
  mode: "keyed",
  parse: calendarStateRow,
  key: (c) => ({ account: c.account }),
});

export const syncing = data({ label: "mail.syncing", initial: { busy: false, at: 0 } });

export const goto = data({ label: "mail.goto", initial: { to: "", at: 0 } });

export const mailBoard = remoteData({
  events,
  calendarStates,
  accounts,
  messages,
  folders,
  searches,
  pages,
  syncing,
  trusted,
  prefs,
  targets,
  routes,
  recipes,
  goto,
});

export const mailAction = z.enum(["archive", "trash", "spam", "inbox", "star", "unstar", "move"]);

export type MailAction = z.infer<typeof mailAction>;

const gone = z.object({ kind: z.literal("gone"), id: z.string() });

const actAnswer = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("done"), action: mailAction }),
  z.object({ kind: z.literal("unsupported"), action: mailAction }),
  gone,
]);

export type ActAnswer = z.infer<typeof actAnswer>;

export const sendAnswer = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sent") }),
  z.object({ kind: z.literal("duplicate") }),
  z.object({ kind: z.literal("failed"), error: z.string() }),
  gone,
]);

export type SendAnswer = z.infer<typeof sendAnswer>;

const attachment = z.object({
  part: z.number(),
  name: z.string(),
  type: z.string(),
  size: z.number(),
});

export type Attachment = z.infer<typeof attachment>;

const address = z.object({ name: z.string(), address: z.string() });
export type Address = z.infer<typeof address>;

const threadItem = z.object({
  id: z.string(),
  fromName: z.string(),
  fromAddr: z.string(),
  date: z.number(),
  unread: z.boolean(),
  text: z.string(),
  srcdoc: z.string(),
  to: z.array(address),
  cc: z.array(address),
});

export type ThreadItem = z.infer<typeof threadItem>;

export const finds = z.object({
  who: z.string(),
  code: z.string(),
  codeBy: z.string(),
  link: z.nullable(z.object({ url: z.string(), host: z.string(), text: z.string() })),
  linkBy: z.string(),
});

export type Finds = z.infer<typeof finds>;

export const answer = z.enum(["yes", "no", "maybe", "waiting"]);

export type Answer = z.infer<typeof answer>;

export const invite = z.object({
  method: z.enum(["request", "cancel", "reply"]),
  uid: z.string(),
  title: z.string(),
  start: z.number(),
  end: z.number(),
  allDay: z.boolean(),
  zone: z.string(),
  repeats: z.string(),
  location: z.string(),
  call: z.string(),
  organizer: address,
  attendees: z.array(z.extend(address, { answer })),
  mine: z.union([answer, z.literal("")]),
});

export type Invite = z.infer<typeof invite>;

const opened = z.object({
  kind: z.literal("message"),
  id: z.string(),
  subject: z.string(),
  from: address,
  to: z.array(address),
  cc: z.array(address),
  date: z.number(),
  srcdoc: z.string(),
  remote: z.number(),
  starred: z.boolean(),
  domain: z.string(),
  trusted: z.boolean(),
  alias: z.string(),
  attachments: z.array(attachment),
  thread: z.array(threadItem),
  finds,
  invite: z.nullable(invite),
});

export type Opened = z.infer<typeof opened>;

export const mailApi = rpc({
  "mail.open": {
    input: z.object({ id: z.string(), images: z.boolean() }),
    output: z.discriminatedUnion("kind", [opened, gone]),
  },
  "mail.brief": {
    input: z.object({ id: z.string() }),
    output: z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("brief"),
        id: z.string(),
        subject: z.string(),
        from: address,
        text: z.string(),
        files: z.number(),
        srcdoc: z.string(),
      }),
      gone,
    ]),
  },
  "mail.mark": {
    input: z.object({ id: z.string(), unread: z.boolean() }),
    output: z.discriminatedUnion("kind", [z.object({ kind: z.literal("marked") }), gone]),
  },
  "mail.more": {
    input: z.object({ box: z.string() }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("more"), depth: z.number(), asked: z.number() }),
      z.object({ kind: z.literal("end"), depth: z.number() }),
      gone,
    ]),
  },
  "mail.markAll": {
    input: z.object({
      ids: z.array(z.string()).check(z.minLength(1), z.maxLength(1000)),
      unread: z.boolean(),
    }),
    output: z.object({ kind: z.literal("marked"), marked: z.number(), gone: z.number() }),
  },
  "mail.actAll": {
    input: z.object({
      ids: z.array(z.string()).check(z.minLength(1), z.maxLength(1000)),
      box: z.string(),
      action: mailAction,
      to: z.optional(z.string()),
    }),
    output: z.object({
      kind: z.literal("acted"),
      action: mailAction,
      done: z.number(),
      unsupported: z.number(),
      gone: z.number(),
      failed: z.number(),
    }),
  },
  "mail.act": {
    input: z.object({
      id: z.string(),
      box: z.string(),
      action: mailAction,
      to: z.optional(z.string()),
    }),
    output: actAnswer,
  },
  "invite.answer": {
    input: z.object({ id: z.string(), uid: z.string(), answer: z.enum(["yes", "no", "maybe"]) }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("answered") }),
      z.object({ kind: z.literal("missing") }),
      z.object({ kind: z.literal("needs") }),
      gone,
    ]),
  },
  "image.trust": {
    input: z.object({ domain: z.string().check(z.minLength(1)), trust: z.boolean() }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("trusted") }),
      z.object({ kind: z.literal("untrusted") }),
    ]),
  },
  "mail.pull": {
    input: z.object({ box: z.string() }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("fresh") }),
      z.object({ kind: z.literal("queued") }),
      gone,
    ]),
  },
  "mail.sync": {
    input: z.object({}),
    output: z.object({ accounts: z.number() }),
  },
  "app.version": { input: z.object({}), output: z.object({ version: z.string() }) },
  "app.quit": { input: z.object({}), output: z.object({ quitting: z.boolean() }) },
  "app.show": {
    input: z.object({ to: z.string().check(z.startsWith("/"), z.maxLength(100_000)) }),
    output: z.object({ shown: z.string(), window: z.enum(["focused", "opened"]) }),
  },
  "app.background": {
    input: z.object({ on: z.boolean() }),
    output: z.object({ on: z.boolean() }),
  },
  "mail.send": {
    input: z.object({
      account: z.string(),
      to: z.array(z.string().check(z.minLength(3))).check(z.minLength(1)),
      cc: z.array(z.string().check(z.minLength(3))),
      subject: z.string(),
      text: z.string(),
      html: z.string(),
      mode: z.enum(["reply", "all", "forward", "new"]),
      quote: z.boolean(),
      reply: z.string(),
      key: z.string().check(z.minLength(8)),
    }),
    output: sendAnswer,
  },
  "folder.show": {
    input: z.object({ account: z.string(), id: z.string(), on: z.boolean() }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("shown"), on: z.boolean() }),
      z.object({ kind: z.literal("fixed") }),
      gone,
    ]),
  },
  "link.open": {
    input: z.object({
      url: z.string().check(z.minLength(1)),
      id: z.string(),
      target: z.optional(z.string()),
      remember: z._default(z.enum(["none", "host", "sender"]), "none"),
    }),
    output: z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("opened"),
        target: z.string(),
        how: z.enum(["chosen", "route", "default"]),
      }),
      z.object({ kind: z.literal("refused") }),
    ]),
  },
  "route.set": {
    input: z.object({
      kind: routeKind,
      who: z.string(),
      host: z.string(),
      target: z.string(),
    }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("set"), id: z.string() }),
      z.object({ kind: z.literal("refused"), reason: z.literal("no-sender") }),
    ]),
  },
  "route.drop": {
    input: z.object({ id: z.string() }),
    output: z.discriminatedUnion("kind", [z.object({ kind: z.literal("dropped") }), gone]),
  },
  "signin.open": {
    input: z.object({ provider }),
    output: z.object({ kind: z.literal("opened") }),
  },
  "code.copy": {
    input: z.object({ code: z.string().check(z.minLength(1), z.maxLength(64)) }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("copied") }),
      z.object({ kind: z.literal("unavailable") }),
    ]),
  },
  "recipe.draft": {
    input: z.object({
      id: z.string(),
      pick: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("link"), url: z.string(), text: z.string() }),
        z.object({
          kind: z.literal("code"),
          value: z.string().check(z.minLength(1), z.maxLength(64)),
          before: z.string(),
        }),
      ]),
    }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("draft"), recipe: recipeShape }),
      gone,
    ]),
  },
  "recipe.try": {
    input: recipeShape,
    output: z.object({
      kind: z.literal("tried"),
      total: z.number(),
      matched: z.number(),
      rows: z.array(
        z.object({ id: z.string(), subject: z.string(), date: z.number(), value: z.string() }),
      ),
    }),
  },
  "recipe.save": {
    input: recipeShape,
    output: z.object({ kind: z.literal("saved"), id: z.string() }),
  },
  "recipe.drop": {
    input: z.object({ id: z.string() }),
    output: z.discriminatedUnion("kind", [z.object({ kind: z.literal("dropped") }), gone]),
  },
  "recipe.import": {
    input: z.object({ text: z.string().check(z.maxLength(200_000)) }),
    output: z.object({ kind: z.literal("imported"), saved: z.number(), skipped: z.number() }),
  },
  "account.remove": {
    input: z.object({ id: z.string() }),
    output: z.discriminatedUnion("kind", [z.object({ kind: z.literal("removed") }), gone]),
  },
});
