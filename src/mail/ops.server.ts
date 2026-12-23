import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { baseVersion as version } from "~/components/health/health";

import { focusWindow, openWindow } from "@/app/launcher.server";

import { accessToken, forgetTokens } from "./auth.server";
import { answerBy, loadCalendarStates, loadEvents } from "./calendar.server";
import { goto, mailAction, mailApi, mailBoard, provider } from "./contract";
import { inviteOf } from "./invite.server";
import { loadBox } from "./meaning.server";
import {
  draftRecipe,
  dropRecipe,
  importRecipes,
  loadRecipes,
  saveRecipe,
  tryRecipe,
} from "./recipe.server";
import { briefOf, readMime, renderMessage } from "./render.server";
import {
  copyCode,
  openSignIn,
  findsOf,
  loadRoutes,
  loadTargets,
  openLink,
  setRoute,
  unsetRoute,
} from "./route.server";
import { buildMail, quoteOf, sendBy } from "./send.server";
import { keepSource } from "./source.server";
import {
  dropAccount,
  claimSend,
  findMessage,
  finishSend,
  flagMessage,
  listAccounts,
  loadAccounts,
  loadFolders,
  loadSearches,
  loadPages,
  placesOf,
  applyAct,
  boxOf,
  loadPrefs,
  loadTrusted,
  setPref,
  isTrusted,
  trustDomain,
  readRaw,
  ownAddresses,
  aliasOf,
  addressesOf,
  threadRows,
} from "./store.server";
import { actBy, pullBox, queueTask, rawBy, showMore, syncAll } from "./sync.server";

export const splitId = operation({
  label: "mail.splitId",
  input: z.string(),
  run: (_, { input }) => {
    const at = input.indexOf(":");
    return { account: input.slice(0, at), pid: input.slice(at + 1) };
  },
});

export const ownerOf = operation({
  label: "mail.owner",
  input: z.string(),
  depends: { splitId, listAccounts, findMessage },
  run: ({ splitId, listAccounts, findMessage }, { input }) => {
    const { account, pid } = splitId.run({ input });
    const owner = listAccounts.run().find((a) => a.id === account);
    const found = findMessage.run({ input: { account, pid } });
    return owner && found
      ? {
          owner,
          pid,
          unread: found.unread === 1,
          starred: found.starred === 1,
          domain: found.from_addr.split("@").at(-1)?.toLowerCase() ?? "",
          thread: found.thread,
          folder: found.folder,
          date: found.date,
          from: found.from_addr,
        }
      : null;
  },
});

export const sourceOf = operation({
  label: "mail.source",
  input: z.object({
    account: z.string(),
    provider,
    user: z.string(),
    pid: z.string(),
  }),
  depends: { readRaw, keepSource, accessToken, rawBy },
  run: async ({ readRaw, keepSource, accessToken, rawBy }, { input }) => {
    const kept = readRaw.run({ input: { account: input.account, pid: input.pid } });
    if (kept) return kept;
    const access = await accessToken.run({
      input: { account: input.account, provider: input.provider },
    });

    const { provider, user, pid } = input;
    const mime = await rawBy.run({ input: { provider, access, user, pid } });
    await keepSource.run({ input: { account: input.account, pid, mime } });
    return mime;
  },
});

const setUnread = operation({
  label: "mail.setUnread",
  input: z.object({ account: z.string(), pids: z.array(z.string()), unread: z.boolean() }),
  depends: { flagMessage, queueTask, invalidate: mailBoard.invalidate },
  run: async ({ flagMessage, queueTask, invalidate }, { input }) => {
    for (const pid of input.pids) {
      flagMessage.run({ input: { account: input.account, pid, unread: input.unread } });
    }
    queueTask.run({ input: { task: { kind: "mark", ...input }, priority: "view" } });
    await invalidate.run({ input: { messages: {}, folders: {} } });
  },
});

export const groupIds = operation({
  label: "mail.group",
  input: z.array(z.string()),
  depends: { ownerOf },
  run: ({ ownerOf }, { input }) => {
    const groups = new Map<
      string,
      { owner: NonNullable<ReturnType<typeof ownerOf.run>>["owner"]; pids: string[]; ids: string[] }
    >();
    const gone: string[] = [];

    for (const id of new Set(input)) {
      const found = ownerOf.run({ input: id });
      if (!found) {
        gone.push(id);
        continue;
      }

      const group = groups.get(found.owner.id) ?? { owner: found.owner, pids: [], ids: [] };
      group.pids.push(found.pid);
      group.ids.push(id);
      groups.set(found.owner.id, group);
    }
    return { groups: [...groups.values()], gone };
  },
});

const textMax = tag<number>({ label: "mail.threadText", default: 700 });
const pageReach = tag<number>({ label: "mail.threadPages", default: 2 });

const blank = { text: "", srcdoc: "", to: [], cc: [] };

export const threadPage = operation({
  label: "mail.threadPage",
  input: z.object({
    id: z.string(),
    mime: z.instanceof(Uint8Array),
    from: z.string(),
    full: z.boolean(),
  }),
  depends: { briefOf, renderMessage, isTrusted, textMax },
  run: async ({ briefOf, renderMessage, isTrusted, textMax }, { input }) => {
    const brief = await briefOf.run({ input: { mime: input.mime } });
    const text = brief.text.replaceAll(/\s+/g, " ").trim().slice(0, textMax);
    if (!input.full) return { ...blank, text };

    const domain = input.from.split("@").at(-1)?.toLowerCase() ?? "";
    const images = domain !== "" && isTrusted.run({ input: { domain } });
    const page = await renderMessage.run({ input: { id: input.id, mime: input.mime, images } });
    return { text, srcdoc: page.srcdoc, to: page.to, cc: page.cc };
  },
});

export const threadOf = operation({
  label: "mail.thread",
  input: z.object({ account: z.string(), pid: z.string(), thread: z.string() }),
  depends: { threadRows, readRaw, threadPage, pageReach },
  run: async ({ threadRows, readRaw, threadPage, pageReach }, { input }) => {
    const rows = threadRows.run({ input: { account: input.account, thread: input.thread } });
    if (rows.length < 2) return [];

    const at = rows.findIndex((r) => r.pid === input.pid);
    return Promise.all(
      rows.map(async (r, i) => {
        const id = `${input.account}:${r.pid}`;
        const mime =
          i === at ? null : readRaw.run({ input: { account: input.account, pid: r.pid } });
        const page = mime
          ? await threadPage.run({
              input: { id, mime, from: r.from_addr, full: Math.abs(i - at) <= pageReach },
            })
          : blank;
        return {
          id,
          fromName: r.from_name || r.from_addr,
          fromAddr: r.from_addr,
          date: r.date,
          unread: r.unread === 1,
          ...page,
        };
      }),
    );
  },
});

export const openMessage = operation({
  label: "mail.open.do",
  input: mailApi["mail.open"].input,
  depends: {
    ownerOf,
    sourceOf,
    renderMessage,
    setUnread,
    isTrusted,
    ownAddresses,
    aliasOf,
    addressesOf,
    threadOf,
    findsOf,
    inviteOf,
  },
  run: async (
    {
      ownerOf,
      sourceOf,
      renderMessage,
      setUnread,
      isTrusted,
      ownAddresses,
      aliasOf,
      addressesOf,
      threadOf,
      findsOf,
      inviteOf,
    },
    { input },
  ) => {
    const found = ownerOf.run({ input: input.id });
    if (!found) return { kind: "gone" as const, id: input.id };
    const { owner, pid, domain } = found;
    const trusted = domain !== "" && isTrusted.run({ input: { domain } });

    const mime = await sourceOf.run({
      input: { account: owner.id, provider: owner.provider, user: owner.email, pid },
    });
    const images = input.images || trusted;
    const page = await renderMessage.run({ input: { id: input.id, mime, images } });
    if (found.unread) {
      await setUnread.run({ input: { account: owner.id, pids: [pid], unread: false } });
    }
    return {
      kind: "message" as const,
      id: input.id,
      ...page,
      starred: found.starred,
      domain,
      trusted,
      finds: await findsOf.run({ input: { mime } }),
      invite: await inviteOf.run({
        input: { mime, own: [owner.email, ...(ownAddresses.run().get(owner.id) ?? [])] },
      }),
      thread: await threadOf.run({ input: { account: owner.id, pid, thread: found.thread } }),
      alias: aliasOf.run({
        input: {
          email: owner.email,
          own: ownAddresses.run().get(owner.id) ?? [],
          rcpt: addressesOf.run({ input: [...page.to, ...page.cc].map((p) => p.address) }),
        },
      }),
    };
  },
});

export const briefMessage = operation({
  label: "mail.brief.do",
  input: mailApi["mail.brief"].input,
  depends: { ownerOf, sourceOf, briefOf, renderMessage, isTrusted },
  run: async ({ ownerOf, sourceOf, briefOf, renderMessage, isTrusted }, { input }) => {
    const found = ownerOf.run({ input: input.id });
    if (!found) return { kind: "gone" as const, id: input.id };

    const { owner, pid, domain } = found;
    const mime = await sourceOf.run({
      input: { account: owner.id, provider: owner.provider, user: owner.email, pid },
    });
    const images = domain !== "" && isTrusted.run({ input: { domain } });
    const page = await renderMessage.run({ input: { id: input.id, mime, images } });
    return {
      kind: "brief" as const,
      id: input.id,
      ...(await briefOf.run({ input: { mime } })),
      srcdoc: page.srcdoc,
    };
  },
});

export const markMany = operation({
  label: "mail.markMany",
  input: z.object({ ids: z.array(z.string()), unread: z.boolean() }),
  depends: { groupIds, setUnread },
  run: async ({ groupIds, setUnread }, { input }) => {
    const { groups, gone } = groupIds.run({ input: input.ids });
    for (const g of groups) {
      await setUnread.run({ input: { account: g.owner.id, pids: g.pids, unread: input.unread } });
    }
    return { marked: groups.flatMap((g) => g.ids), gone };
  },
});

export const markMessage = operation({
  label: "mail.mark.do",
  input: mailApi["mail.mark"].input,
  depends: { markMany },
  run: async ({ markMany }, { input }) => {
    const out = await markMany.run({ input: { ids: [input.id], unread: input.unread } });
    if (out.gone.length) return { kind: "gone" as const, id: input.id };
    return { kind: "marked" as const };
  },
});

const actGroup = operation({
  label: "mail.act.group",
  input: z.object({
    account: z.string(),
    provider,
    user: z.string(),
    pids: z.array(z.string()),
    from: z.string(),
    action: mailAction,
    to: z.optional(z.string()),
  }),
  depends: { accessToken, actBy, placesOf, applyAct },
  run: async (deps, { input }) => {
    const { account, provider, user, pids, from, action, to } = input;
    const access = await deps.accessToken.run({ input: { account, provider } });
    const places = deps.placesOf.run({ input: { account } });
    const done = await deps.actBy.run({
      input: { provider, access, user, pids, action, from, to, places },
    });
    if (done === "unsupported") return done;

    for (const pid of pids) deps.applyAct.run({ input: { account, pid, from, action } });
    return done;
  },
});

export const actMany = operation({
  label: "mail.actMany",
  input: z.object({
    ids: z.array(z.string()),
    box: z.string(),
    action: mailAction,
    to: z.optional(z.string()),
  }),
  depends: { groupIds, boxOf, actGroup, invalidate: mailBoard.invalidate },
  run: async (deps, { input }) => {
    const { groups, gone } = deps.groupIds.run({ input: input.ids });
    const { folder: from } = deps.boxOf.run({ input: input.box });
    const done: string[] = [];
    const unsupported: string[] = [];
    const failed: { ids: string[]; error: unknown }[] = [];
    const out = { done, unsupported, gone, failed };

    for (const g of groups) {
      const settled = await deps.actGroup.settle({
        input: {
          account: g.owner.id,
          provider: g.owner.provider,
          user: g.owner.email,
          pids: g.pids,
          from,
          action: input.action,
          to: input.to,
        },
      });
      if (settled.status !== "success") {
        out.failed.push({
          ids: g.ids,
          error: settled.status === "failed" ? settled.error : "cancelled",
        });
      } else out[settled.value].push(...g.ids);
    }
    if (out.done.length) await deps.invalidate.run({ input: { messages: {} } });
    return out;
  },
});

export const actOn = operation({
  label: "mail.act.do",
  input: mailApi["mail.act"].input,
  depends: { actMany },
  run: async ({ actMany }, { input }) => {
    const out = await actMany.run({ input: { ...input, ids: [input.id] } });
    const failed = out.failed[0];
    if (failed) throw failed.error;

    if (out.gone.length) return { kind: "gone" as const, id: input.id };
    if (out.unsupported.length) return { kind: "unsupported" as const, action: input.action };
    return { kind: "done" as const, action: input.action };
  },
});

export const markAll = operation({
  label: "mail.markAll.do",
  input: mailApi["mail.markAll"].input,
  depends: { markMany },
  run: async ({ markMany }, { input }) => {
    const out = await markMany.run({ input });
    return { kind: "marked" as const, marked: out.marked.length, gone: out.gone.length };
  },
});

export const actAll = operation({
  label: "mail.actAll.do",
  input: mailApi["mail.actAll"].input,
  depends: { actMany },
  run: async ({ actMany }, { input }) => {
    const out = await actMany.run({ input });
    return {
      kind: "acted" as const,
      action: input.action,
      done: out.done.length,
      unsupported: out.unsupported.length,
      gone: out.gone.length,
      failed: out.failed.flatMap((f) => f.ids).length,
    };
  },
});

export const trustImages = operation({
  label: "image.trust.do",
  input: mailApi["image.trust"].input,
  depends: { trustDomain, invalidate: mailBoard.invalidate },
  run: async ({ trustDomain, invalidate }, { input, clock }) => {
    const out = trustDomain.run({ input: { ...input, at: clock.currentTimeMillis() } });
    await invalidate.run({ input: { trusted: {} } });
    return out;
  },
});

export const setBackground = operation({
  label: "app.background.do",
  input: mailApi["app.background"].input,
  depends: { setPref, invalidate: mailBoard.invalidate },
  run: async ({ setPref, invalidate }, { input }) => {
    setPref.run({ input: { key: "background", value: input.on ? "on" : "off" } });
    await invalidate.run({ input: { prefs: {} } });
    return { on: input.on };
  },
});

const person = z.object({ name: z._default(z.string(), ""), address: z._default(z.string(), "") });

const people = z.catch(z.array(person), []);

export const replyOf = operation({
  label: "mail.replyOf",
  input: z.string(),
  depends: { ownerOf, sourceOf, readMime },
  run: async ({ ownerOf, sourceOf, readMime }, { input }) => {
    const found = ownerOf.run({ input });
    if (!found) return null;

    const { owner, pid } = found;
    const mime = await sourceOf.run({
      input: { account: owner.id, provider: owner.provider, user: owner.email, pid },
    });
    const mail = await readMime.run({ input: { mime } });
    const id = mail.messageId ?? "";
    const before = (mail.references ?? "").split(/\s+/).filter(Boolean);
    const from = z.catch(person, { name: "", address: found.from }).parse(mail.from);
    return {
      account: owner.id,
      inReplyTo: id,
      references: id ? [...before, id] : before,
      thread: found.thread,
      original: {
        from,
        date: found.date,
        to: people.parse(mail.to),
        cc: people.parse(mail.cc),
        subject: mail.subject ?? "",
        html: mail.html ?? "",
        text: mail.text ?? "",
      },
    };
  },
});

const deliver = operation({
  label: "mail.deliver",
  input: z.object({
    account: z.string(),
    provider,
    user: z.string(),
    raw: z.instanceof(Uint8Array),
    to: z.array(z.string()),
    thread: z.string(),
  }),
  depends: { accessToken, sendBy },
  run: async ({ accessToken, sendBy }, { input }) => {
    const { account, provider, ...mail } = input;
    const sent = await accessToken
      .run({ input: { account, provider } })
      .then((access) => sendBy.settle({ input: { provider, access, ...mail } }))
      .catch((error: unknown) => ({ status: "failed" as const, error }));
    if (sent.status === "success") return "";

    const cause = sent.status === "failed" ? sent.error : sent.reason;
    return cause instanceof Error ? cause.message : String(cause);
  },
});

const noReply = tag<{ account: string; inReplyTo: string; references: string[]; thread: string }>({
  label: "mail.noReply",
  default: { account: "", inReplyTo: "", references: [], thread: "" },
});

const noQuote = tag<{ html: string; text: string }>({
  label: "mail.noQuote",
  default: { html: "", text: "" },
});

const sendMaterial = operation({
  label: "mail.material",
  input: z.object({
    reply: z.string(),
    mode: z.enum(["reply", "all", "forward", "new"]),
    quote: z.boolean(),
  }),
  depends: { replyOf, quoteOf, noReply, noQuote },
  run: async ({ replyOf, quoteOf, noReply, noQuote }, { input }) => {
    if (!input.reply) return { reply: noReply, quote: noQuote };

    const found = await replyOf.run({ input: input.reply });
    if (!found) return null;

    const forward = input.mode === "forward";
    const quote = input.quote
      ? quoteOf.run({ input: { forward, original: found.original } })
      : noQuote;
    return { reply: forward ? noReply : found, quote };
  },
});

const composeSend = operation({
  label: "mail.compose",
  input: mailApi["mail.send"].input,
  depends: { listAccounts, sendMaterial, buildMail, deliver, queueTask },
  run: async (deps, { input }) => {
    const owner = deps.listAccounts.run().find((a) => a.id === input.account);
    if (!owner) return { kind: "gone" as const, id: input.account };

    const material = await deps.sendMaterial.run({ input });
    if (!material) return { kind: "gone" as const, id: input.reply };

    const { reply, quote } = material;
    const { to, cc, subject } = input;
    const from = { name: owner.name, address: owner.email };
    const raw = await deps.buildMail.run({
      input: {
        from,
        to,
        cc,
        subject,
        text: input.text + quote.text,
        html: input.html ? input.html + quote.html : "",
        inReplyTo: reply.inReplyTo,
        references: reply.references,
      },
    });

    const thread = owner.provider === "google" && reply.account === owner.id ? reply.thread : "";
    const { id: account, provider, email: user } = owner;
    const error = await deps.deliver.run({
      input: { account, provider, user, raw, to: [...to, ...cc], thread },
    });
    if (error) return { kind: "failed" as const, error };

    deps.queueTask.run({ input: { task: { kind: "inbox", account }, priority: "view" } });
    return { kind: "sent" as const };
  },
});

export const sendMail = operation({
  label: "mail.send.do",
  input: mailApi["mail.send"].input,
  depends: { claimSend, finishSend, composeSend },
  run: async ({ claimSend, finishSend, composeSend }, { input, clock }) => {
    const claim = claimSend.run({ input: { key: input.key, at: clock.currentTimeMillis() } });
    if (claim === "sent") return { kind: "sent" as const };
    if (claim === "sending") return { kind: "duplicate" as const };

    const out = await composeSend.settle({ input });
    const answer =
      out.status === "success" ? out.value : { kind: "failed" as const, error: "Could not send" };
    finishSend.run({ input: { key: input.key, sent: answer.kind === "sent" } });
    return answer;
  },
});

export const showFolder = operation({
  label: "folder.show.do",
  input: mailApi["folder.show"].input,
  depends: { loadFolders, setPref, queueTask, invalidate: mailBoard.invalidate },
  run: async ({ loadFolders, setPref, queueTask, invalidate }, { input }) => {
    const found = loadFolders
      .run({ input: { account: input.account } })
      .find((f) => f.id === input.id);
    if (!found) return { kind: "gone" as const, id: `${input.account}~${input.id}` };
    if (found.kind === "inbox") return { kind: "fixed" as const };

    setPref.run({
      input: { key: `folder:${found.account}~${found.id}`, value: input.on ? "on" : "off" },
    });
    await invalidate.run({ input: { prefs: {}, folders: {} } });
    if (input.on) {
      queueTask.run({
        input: { task: { kind: "counts", account: input.account }, priority: "inbox" },
      });
    }
    return { kind: "shown" as const, on: input.on };
  },
});

export const syncNow = operation({
  label: "mail.sync.do",
  input: mailApi["mail.sync"].input,
  depends: { syncAll },
  run: async ({ syncAll }) => syncAll.run(),
});

export const removeAccount = operation({
  label: "account.remove.do",
  input: mailApi["account.remove"].input,
  depends: { dropAccount, forgetTokens, invalidate: mailBoard.invalidate },
  run: async ({ dropAccount, forgetTokens, invalidate }, { input }) => {
    const out = dropAccount.run({ input: { id: input.id } });
    if (out.kind === "gone") return out;
    await forgetTokens.run({ input: { account: input.id } });
    await invalidate.run({ input: { accounts: {}, messages: {}, events: {}, calendarStates: {} } });
    return out;
  },
});

const answerRefusedBy = tag<readonly number[]>({
  label: "invite.refusedBy",
  default: [401, 403],
});

export const answerInvite = operation({
  label: "invite.answer.do",
  input: mailApi["invite.answer"].input,
  depends: { ownerOf, accessToken, answerBy, queueTask, refusedBy: answerRefusedBy },
  run: async (deps, { input }) => {
    const found = deps.ownerOf.run({ input: input.id });
    if (!found || found.owner.provider === "gmail") return { kind: "gone" as const, id: input.id };

    const { owner } = found;
    const done = await deps.accessToken
      .run({ input: { account: owner.id, provider: owner.provider, aim: "calendar" } })
      .then((access) =>
        deps.answerBy.settle({
          input: { provider: owner.provider, access, uid: input.uid, answer: input.answer },
        }),
      );
    if (done.status !== "success") {
      const status = z
        .object({ payload: z.object({ status: z.number() }) })
        .safeParse(done.status === "failed" ? done.error : {});
      if (status.success && deps.refusedBy.includes(status.data.payload.status)) {
        return { kind: "needs" as const };
      }
      throw done.status === "failed" ? done.error : new Error("cancelled");
    }
    deps.queueTask.run({
      input: { task: { kind: "calendar", account: owner.id }, priority: "view" },
    });
    return { kind: done.value };
  },
});

const tellVersion = operation({
  label: "app.version.do",
  input: mailApi["app.version"].input,
  run: () => ({ version }),
});

export const endServer = tag<() => void>({
  label: "app.endServer",
  default: () => void setTimeout(() => process.kill(process.pid, "SIGTERM"), 200),
});

const quitServer = operation({
  label: "app.quit.do",
  input: mailApi["app.quit"].input,
  depends: { endServer },
  run: ({ endServer }) => {
    endServer();
    return { quitting: true };
  },
});

const showApp = operation({
  label: "app.show.do",
  input: mailApi["app.show"].input,
  depends: { goto: goto.controller, focusWindow, openWindow },
  run: async ({ goto, focusWindow, openWindow }, { input, clock }) => {
    goto.set({ to: input.to, at: clock.currentTimeMillis() });
    const focused = await focusWindow.run();
    if (focused === "focused") return { shown: input.to, window: focused };

    openWindow.run();
    return { shown: input.to, window: "opened" as const };
  },
});

export const mailOps = {
  "app.version": tellVersion,
  "app.quit": quitServer,
  "app.show": showApp,
  "mail.open": openMessage,
  "mail.brief": briefMessage,
  "mail.mark": markMessage,
  "mail.more": showMore,
  "mail.markAll": markAll,
  "mail.actAll": actAll,
  "mail.sync": syncNow,
  "mail.pull": pullBox,
  "image.trust": trustImages,
  "app.background": setBackground,
  "folder.show": showFolder,
  "mail.send": sendMail,
  "mail.act": actOn,
  "account.remove": removeAccount,
  "link.open": openLink,
  "route.set": setRoute,
  "route.drop": unsetRoute,
  "code.copy": copyCode,
  "signin.open": openSignIn,
  "recipe.draft": draftRecipe,
  "recipe.try": tryRecipe,
  "recipe.save": saveRecipe,
  "recipe.drop": dropRecipe,
  "recipe.import": importRecipes,
  "invite.answer": answerInvite,
} as const;

export const mailLoads = {
  accounts: loadAccounts,
  messages: loadBox,
  folders: loadFolders,
  searches: loadSearches,
  pages: loadPages,
  trusted: loadTrusted,
  prefs: loadPrefs,
  targets: loadTargets,
  routes: loadRoutes,
  recipes: loadRecipes,
  events: loadEvents,
  calendarStates: loadCalendarStates,
} as const;
