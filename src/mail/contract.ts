import { data, remoteData, rpc } from "@tinkered/core";
import { z } from "zod";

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

export const syncing = data({ label: "mail.syncing", initial: { busy: false, at: 0 } });

export const goto = data({ label: "mail.goto", initial: { to: "", at: 0 } });

export const mailBoard = remoteData({
  accounts,
  messages,
  folders,
  syncing,
  trusted,
  prefs,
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
  "mail.act": {
    input: z.object({
      id: z.string(),
      box: z.string(),
      action: mailAction,
      to: z.string().optional(),
    }),
    output: actAnswer,
  },
  "image.trust": {
    input: z.object({ domain: z.string().min(1), trust: z.boolean() }),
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
  "app.background": {
    input: z.object({ on: z.boolean() }),
    output: z.object({ on: z.boolean() }),
  },
  "folder.show": {
    input: z.object({ account: z.string(), id: z.string(), on: z.boolean() }),
    output: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("shown"), on: z.boolean() }),
      z.object({ kind: z.literal("fixed") }),
      gone,
    ]),
  },
  "account.remove": {
    input: z.object({ id: z.string() }),
    output: z.discriminatedUnion("kind", [z.object({ kind: z.literal("removed") }), gone]),
  },
});
