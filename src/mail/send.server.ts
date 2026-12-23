import { capsule, operation, tag } from "@tinkered/core";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import sanitize from "sanitize-html";
import { z } from "zod/mini";

import { provider } from "./contract";
import { googleSend } from "./google.server";

export type SmtpLogin = {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly user: string;
  readonly access: string;
};

export type SmtpMail = {
  readonly from: string;
  readonly to: readonly string[];
  readonly raw: Uint8Array;
};

export type SendSmtp = (login: SmtpLogin, mail: SmtpMail) => Promise<string>;

const sender = tag<SendSmtp>({
  label: "smtp.send",
  default: async (login, mail) => {
    const transport = nodemailer.createTransport({
      host: login.host,
      port: login.port,
      secure: login.secure,
      requireTLS: !login.secure,
      auth: { type: "OAuth2", user: login.user, accessToken: login.access },
    });
    try {
      const info = await transport.sendMail({
        envelope: { from: mail.from, to: [...mail.to] },
        raw: Buffer.from(mail.raw),
      });
      return String(info.response);
    } finally {
      transport.close();
    }
  },
});

export const smtp = capsule({
  label: "smtp",
  config: { send: sender },
  hooks: {
    async start({ config, next }) {
      await next();
      return { send: config.send };
    },
  },
});

const smtpHosts = tag<
  Readonly<Record<"microsoft" | "gmail", { host: string; port: number; secure: boolean }>>
>({
  label: "smtp.hosts",
  default: {
    microsoft: { host: "smtp.office365.com", port: 587, secure: false },
    gmail: { host: "smtp.gmail.com", port: 465, secure: true },
  },
});

const person = z.object({ name: z.string(), address: z.string() });

export const buildMail = operation({
  label: "send.build",
  input: z.object({
    from: person,
    to: z.array(z.string()),
    cc: z.array(z.string()),
    subject: z.string(),
    text: z.string(),
    html: z.string(),
    inReplyTo: z.string(),
    references: z.array(z.string()),
  }),
  run: async (_, { input }) => {
    const composer = new MailComposer({
      from: input.from.name === input.from.address ? input.from.address : input.from,
      to: input.to,
      cc: input.cc,
      subject: input.subject,
      text: input.text,
      html: input.html || undefined,
      inReplyTo: input.inReplyTo || undefined,
      references: input.references.length ? input.references : undefined,
    });
    const raw: Buffer = await composer.compile().build();
    return new Uint8Array(raw);
  },
});

export const sendBy = operation({
  label: "send.by",
  input: z.object({
    provider,
    access: z.string(),
    user: z.string(),
    raw: z.instanceof(Uint8Array),
    to: z.array(z.string()),
    thread: z.string(),
  }),
  depends: { door: smtp, smtpHosts, googleSend },
  run: async ({ door, smtpHosts, googleSend }, { input }) => {
    const { provider, access, user, raw, to, thread } = input;
    if (provider === "google") return googleSend.run({ input: { access, raw, thread } });

    return door.send({ ...smtpHosts[provider], user, access }, { from: user, to, raw });
  },
});

const quoteWhen = tag<Intl.DateTimeFormat>({
  label: "send.quoteWhen",
  default: new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }),
});

const quoteTags = tag<string[]>({
  label: "send.quoteTags",
  default: [...sanitize.defaults.allowedTags, "img", "font", "center", "u", "s", "hr"],
});

const quoteStyle = tag<string>({
  label: "send.quoteStyle",
  default: "margin:0 0 0 0.8ex;border-left:1px solid #ccc;padding-left:1ex",
});

const original = z.object({
  from: person,
  date: z.number(),
  to: z.array(person),
  cc: z.array(person),
  subject: z.string(),
  html: z.string(),
  text: z.string(),
});

export const nameOf = operation({
  label: "send.name",
  input: person,
  run: (_, { input }) => (input.name ? `${input.name} <${input.address}>` : input.address),
});

const quoteHead = operation({
  label: "send.quoteHead",
  input: z.object({ forward: z.boolean(), original }),
  depends: { quoteWhen, nameOf },
  run: ({ quoteWhen, nameOf }, { input }) => {
    const { from, date, to, cc, subject } = input.original;
    const who = nameOf.run({ input: from });
    const when = quoteWhen.format(new Date(date));
    if (!input.forward) return [`On ${when}, ${who} wrote:`];

    const toNames = to.map((p) => nameOf.run({ input: p })).join(", ");
    const ccNames = cc.map((p) => nameOf.run({ input: p })).join(", ");
    return [
      "---------- Forwarded message ---------",
      `From: ${who}`,
      `Date: ${when}`,
      `Subject: ${subject}`,
      `To: ${toNames}`,
      ...(ccNames ? [`Cc: ${ccNames}`] : []),
    ];
  },
});

export const quoteOf = operation({
  label: "send.quote",
  input: z.object({ forward: z.boolean(), original }),
  depends: { quoteHead, quoteTags, quoteStyle },
  run: ({ quoteHead, quoteTags, quoteStyle }, { input }) => {
    const { html, text } = input.original;
    const lines = quoteHead.run({ input });

    const body = html
      ? sanitize(html, {
          allowedTags: quoteTags,
          allowedAttributes: {
            ...sanitize.defaults.allowedAttributes,
            img: ["src", "alt", "width", "height"],
          },
          allowedSchemes: ["http", "https", "mailto"],
        })
      : Bun.escapeHTML(text).replaceAll("\n", "<br>");
    const head = lines.map((l) => Bun.escapeHTML(l)).join("<br>");
    const quoted = input.forward ? body : `<blockquote style="${quoteStyle}">${body}</blockquote>`;

    const plain = input.forward ? text : text.replace(/^/gm, "> ");
    return {
      html: `<br><div class="quote">${head}<br>${quoted}</div>`,
      text: `\n\n${lines.join("\n")}\n${plain}`,
    };
  },
});
