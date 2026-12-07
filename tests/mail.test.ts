import { makeTestClock } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import type { Account, MailAction, Opened, Row } from "@/mail/contract";
import { drawFace, orgOf } from "@/mail/face.server";
import { announce } from "@/mail/notify.server";
import { threadPage } from "@/mail/ops.server";
import { aimPeek, hidePeek, peek, showPeek } from "@/mail/peek";
import { proxyLink } from "@/mail/render.server";
import { addressesOf, aliasOf, foldText } from "@/mail/store.server";
import { markRemote } from "@/mail/sync.server";
import { throttle } from "@/mail/throttle.server";

import { boot, origin, until } from "./support/mail-world";

const closers: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

async function world(options: Parameters<typeof boot>[0] = {}) {
  const w = await boot(options);
  closers.push(w.close);

  const box = (name: string) => {
    const reader = w.tab.resolve(
      mail.board.messages.where({ box: name }, { order: "-date", limit: 50 }),
    );
    reader.watch(() => undefined);
    return { rows: (): readonly Row[] => reader.get() };
  };
  const accounts = () => {
    const reader = w.tab.resolve(mail.board.accounts.where({}));
    reader.watch(() => undefined);
    return { list: (): readonly Account[] => reader.get() };
  };
  const open = async (id: string, images = false) =>
    w.tab.run(mail.api["mail.open"], { input: { id, images } });
  return { ...w, box, accounts, open };
}

const pids = (rows: readonly Row[]) =>
  rows.map((r) => r.id.split(":")[1] ?? "").sort((a, b) => a.localeCompare(b));

test("Gmail: sign in, the first pull fills the inbox, a tab sees it live", async () => {
  const w = await world();
  const seen = w.accounts();
  const all = w.box("all");

  const { start, back } = await w.signIn("google");
  expect(start.status).toBe(302);
  expect(start.headers.get("location")).toContain("accounts.google.com");
  expect(start.headers.get("location")).toContain("code_challenge_method=S256");
  expect(back.status).toBe(302);
  expect(back.headers.get("location")).toMatch(/^http:\/\/127\.0\.0\.1:6245\/box\/g-/);

  await until(() => all.rows().length === 2);
  expect(pids(all.rows())).toEqual(["m1", "m2"]);
  const m1 = all.rows().find((r) => r.id.endsWith(":m1"));
  expect(m1).toMatchObject({ fromName: "Ann Lee", unread: true, starred: true, attach: true });
  expect(m1?.snippet).toBe("snippet m1 it's & more");
  expect(all.rows().find((r) => r.id.endsWith(":m2"))).toMatchObject({
    fromName: "bo@example.org",
  });
  await until(() => seen.list()[0]?.syncedAt !== 0);
  expect(seen.list()).toMatchObject([{ provider: "google", email: "ann@gmail.com", error: "" }]);
  expect(w.kept.get(`refresh:${seen.list()[0]?.id}`)).toBe("g-rt");
});

test("open: a safe page for the frame, marked read; images only when asked", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const raws = () => w.world.requests.filter((r) => r.url.includes("format=raw")).length;
  await until(() => raws() === 2);
  const id = all.rows().find((r) => r.id.endsWith(":m1"))?.id ?? "";

  const out = await w.open(id);
  if (out.kind !== "message") throw new Error("not opened");
  const page: Opened = out;
  expect(page).toMatchObject({ subject: "Hello there", remote: 2, from: { name: "Ann Lee" } });
  expect(page.to.map((p) => p.name)).toEqual(["Me", "Bo"]);
  expect(page.cc.map((p) => p.address)).toEqual(["cy@example.org"]);
  expect(page.srcdoc).not.toContain("<script");
  expect(page.srcdoc).not.toContain("onclick");
  expect(page.srcdoc).toContain("Content-Security-Policy");
  expect(page.srcdoc).toContain(`${origin}/api/att/${encodeURIComponent(id)}/cid/logo%40x`);
  expect(page.srcdoc).toContain(
    'style="width:600px;aspect-ratio:600/200;height:auto" data-blocked="1">Banner</span>',
  );
  expect(page.srcdoc).toContain('style="display:none" data-blocked="1"></span>');
  expect(page.srcdoc).not.toContain("img.example");
  expect(page.srcdoc).toContain('target="_blank"');
  expect(page.attachments).toEqual([{ part: 1, name: "notes.txt", type: "text/plain", size: 9 }]);
  await until(() => all.rows().find((r) => r.id === id)?.unread === false);
  expect(await w.batches()).toContainEqual({
    ids: ["m1"],
    addLabelIds: [],
    removeLabelIds: ["UNREAD"],
  });

  const shown = await w.open(id, true);
  if (shown.kind !== "message") throw new Error("not opened");
  expect(shown.srcdoc).toContain(`${origin}/api/img?u=https%3A%2F%2Fimg.example%2Fa.png`);
  expect(raws()).toBe(2);

  const text = await w.open(all.rows().find((r) => r.id.endsWith(":m2"))?.id ?? "");
  if (text.kind !== "message") throw new Error("not opened");
  expect(text.srcdoc).toContain('<a href="https://x.org/a?b=1" target="_blank"');
  expect(text.srcdoc).toContain("&lt;now&gt;");

  expect(await w.open(`${id}x`)).toEqual({ kind: "gone", id: `${id}x` });
});

test("open: a provider that will not mark it read still opens it", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const id = all.rows().find((r) => r.id.endsWith(":m1"))?.id ?? "";

  w.world.markFails = true;
  expect((await w.open(id)).kind).toBe("message");
  await until(() => w.world.requests.some((r) => r.url.endsWith("/messages/batchModify")));
  await until(() => all.rows().find((r) => r.id === id)?.unread === true);
  await until(() => w.server.resolve(throttle).size() === 0);
  expect(
    await w.server.run(markRemote, { input: { account: "g-0", pids: ["x"], unread: false } }),
  ).toBe("gone");
});

test("mark: unread again, or gone", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const id = all.rows().find((r) => r.id.endsWith(":m2"))?.id ?? "";

  expect(await w.tab.run(mail.api["mail.mark"], { input: { id, unread: true } })).toEqual({
    kind: "marked",
  });
  await until(() => all.rows().find((r) => r.id === id)?.unread === true);
  expect(await w.tab.run(mail.api["mail.mark"], { input: { id: "g-0:zz", unread: true } })).toEqual(
    {
      kind: "gone",
      id: "g-0:zz",
    },
  );
});

test("attachments, inline images and the image proxy", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const id = encodeURIComponent(all.rows().find((r) => r.id.endsWith(":m1"))?.id ?? "");

  const file = await w.get(`/api/att/${id}/1`);
  expect(file.status).toBe(200);
  expect(await file.text()).toBe("the notes");
  expect(file.headers.get("x-content-type-options")).toBe("nosniff");
  expect((await w.get(`/api/att/${id}/cid/logo%40x`)).headers.get("content-type")).toBe(
    "image/png",
  );
  expect((await w.get(`/api/att/${id}/9`)).status).toBe(404);
  expect((await w.get(`/api/att/${encodeURIComponent("g-0:m1")}/1`)).status).toBe(404);

  const link = w.server.run(proxyLink, { input: "https://img.example/a.png" });
  const image = await w.get(new URL(link).pathname + new URL(link).search);
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toBe("image/png");
  const forged = new URL(link);
  forged.searchParams.set("s", "0");
  expect((await w.get(forged.pathname + forged.search)).status).toBe(403);
  const page = new URL(w.server.run(proxyLink, { input: "https://img.example/page" }));
  expect((await w.get(page.pathname + page.search)).status).toBe(404);
});

test("Gmail delta: added, deleted and gone messages; a dead cursor pulls the whole inbox", async () => {
  const w = await world();
  const all = w.box("all");
  const seen = w.accounts();
  await w.signIn("google");
  await until(() => all.rows().length === 2);

  expect(await w.tab.run(mail.api["mail.sync"], { input: {} })).toEqual({ accounts: 1 });
  await until(() => pids(all.rows()).join() === "m1,m4");

  w.world.history = "dead";
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => pids(all.rows()).join() === "m1,m2");

  w.world.history = "broken";
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => seen.list()[0]?.error === "ProviderFailed 500");
});

test("sync on an idle queue marks it busy; a sync while that job runs adds nothing", async () => {
  const w = await world();
  const seen = w.accounts();
  const all = w.box("all");
  const syncing = w.tab.resolve(mail.board.syncing);
  syncing.watch(() => undefined);
  const queue = w.server.resolve(throttle);
  const idle = () => queue.jobs().pending.length + queue.jobs().running.length === 0;
  await w.signIn("google");
  await until(() => all.rows().length === 2 && seen.list()[0]?.syncedAt !== 0 && idle());

  w.world.broken = "stall";
  expect(await w.tab.run(mail.api["mail.sync"], { input: {} })).toEqual({ accounts: 1 });
  expect(queue.jobs().running).toEqual([`inbox:${seen.list()[0]?.id}`]);
  await until(() => syncing.get().busy);

  expect(await w.tab.run(mail.api["mail.sync"], { input: {} })).toEqual({ accounts: 1 });
  expect(queue.jobs()).toEqual({ pending: [], running: [`inbox:${seen.list()[0]?.id}`] });
  await until(() => seen.list()[0]?.error === "ProviderTimeout");
});

test("Gmail busy: a 429 is tried again with a pause; one that stays shows its status", async () => {
  const w = await world();
  const seen = w.accounts();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2 && seen.list()[0]?.syncedAt !== 0);

  w.world.busy = 3;
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => w.world.busy === 0);
  await new Promise((r) => setTimeout(r, 50));
  expect(seen.list()[0]?.error).toBe("");

  w.world.busy = 1_000;
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => seen.list()[0]?.error === "ProviderFailed 429");
});

test("broken replies: each kind fails its sync with a name, and is logged", async () => {
  const w = await world();
  const seen = w.accounts();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2 && seen.list()[0]?.syncedAt !== 0);
  const logged = (message: string) => w.world.logs.filter((l) => l.message === message);

  const cases = [
    ["garbage", "ProviderMalformed", "provider.malformed"],
    ["shape", "ProviderMalformed", "provider.malformed"],
    ["cut", "ProviderIncomplete 200", "provider.incomplete"],
    ["down", "ProviderUnreachable", "provider.unreachable"],
    ["stall", "ProviderTimeout", "provider.timeout"],
  ] as const;
  for (const [broken, error, message] of cases) {
    w.world.broken = broken;
    await w.tab.run(mail.api["mail.sync"], { input: {} });
    await until(() => seen.list()[0]?.error === error);
    expect(logged(message).length).toBeGreaterThan(0);

    w.world.broken = "none";
    await w.tab.run(mail.api["mail.sync"], { input: {} });
    await until(() => seen.list()[0]?.error === "");
  }
  expect(logged("provider.slow").length).toBeGreaterThan(0);
  expect(logged("provider.timeout")[0]?.attributes).toMatchObject({ family: "google" });
}, 15_000);

test("Outlook: sign in at the root, IMAP fills the inbox, open and flag over IMAP", async () => {
  const w = await world();
  const all = w.box("all");
  const seen = w.accounts();
  const { start, back } = await w.signIn("microsoft");
  const auth = new URL(start.headers.get("location") ?? "");
  expect(auth.host).toBe("login.microsoftonline.com");
  expect(auth.searchParams.get("redirect_uri")).toBe("http://localhost:6245");
  expect(auth.searchParams.get("scope")).toContain("IMAP.AccessAsUser.All");
  expect(back.headers.get("location")).toMatch(/\/box\/m-/);

  await until(() => all.rows().length === 2);
  expect(seen.list()).toMatchObject([
    { provider: "microsoft", email: "bo@outlook.com", name: "bo@outlook.com" },
  ]);
  const one = all.rows().find((r) => r.id.endsWith(":INBOX/11"));
  expect(one).toMatchObject({ fromName: "Cy", unread: true, starred: true, attach: true });
  expect(all.rows().find((r) => r.id.endsWith(":INBOX/12"))).toMatchObject({
    fromName: "dee@outlook.com",
    thread: "subj:imap two",
    unread: false,
  });

  await until(() => w.world.imap.includes("sources:11,12"));
  const opened = await w.open(one?.id ?? "");
  expect(opened.kind).toBe("message");
  await until(() => w.world.imap.includes("flag:11:true"));
  expect(w.world.imap).toEqual([
    "login:outlook.office365.com",
    "list",
    "sources:11,12",
    "flag:11:true",
  ]);

  w.world.imapDown = true;
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => seen.list()[0]?.error !== "");
  expect(w.world.imap.slice(-2)).toEqual(["list", "logout"]);

  w.world.imapDown = false;
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => seen.list()[0]?.error === "");
  expect(w.world.imap.filter((step) => step.startsWith("login"))).toHaveLength(2);

  await w.close();
  await until(() => w.world.imap.at(-1) === "logout");
});

test("Gmail with Thunderbird's client: sign in at the root, IMAP on imap.gmail.com, Gmail folders", async () => {
  const w = await world();
  const all = w.box("all");
  const seen = w.accounts();
  const folders = w.tab.resolve(mail.board.folders.where({}));
  folders.watch(() => undefined);
  const { start, back } = await w.signIn("gmail");
  const auth = new URL(start.headers.get("location") ?? "");
  expect(auth.host).toBe("accounts.google.com");
  expect(auth.searchParams.get("client_id")).toMatch(/^406964657835-/);
  expect(auth.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:6245");
  expect(auth.searchParams.get("scope")).toContain("https://mail.google.com/");
  expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
  expect(back.headers.get("location")).toMatch(/\/box\/t-/);

  await until(() => all.rows().length === 2 && folders.get().length === 5);
  expect(seen.list()).toMatchObject([{ provider: "gmail", email: "cy@gmail.com", name: "Cy" }]);
  expect(w.world.imap[0]).toBe("login:imap.gmail.com");
  const kinds = Object.fromEntries(folders.get().map((f) => [f.id, f.kind]));
  expect(kinds).toEqual({
    INBOX: "inbox",
    "[Gmail]/All Mail": "archive",
    "[Gmail]/Sent Mail": "sent",
    "[Gmail]/Spam": "spam",
    "[Gmail]/Trash": "trash",
  });

  const tid = seen.list()[0]?.id ?? "";
  const act = (target: string, action: MailAction) =>
    w.tab.run(mail.api["mail.act"], { input: { id: target, box: tid, action } });
  expect(await act(`${tid}:INBOX/11`, "archive")).toEqual({ kind: "done", action: "archive" });
  expect(await act(`${tid}:INBOX/12`, "trash")).toEqual({ kind: "done", action: "trash" });
  expect(w.world.imap.filter((step) => step.startsWith("move"))).toEqual([
    "move:11>[Gmail]/All Mail",
    "move:12>[Gmail]/Trash",
  ]);
});

test("background: on by default; the switch is kept and the desktop shell reads it", async () => {
  const w = await world();
  const prefs = w.tab.resolve(mail.board.prefs.where({}));
  prefs.watch(() => undefined);
  const read = async () => (await (await w.get("/api/app")).json()).background;
  expect(await read()).toBe(true);
  expect(await (await w.get("/api/app")).json()).toMatchObject({ shell: null, pid: null });

  expect(await w.tab.run(mail.api["app.background"], { input: { on: false } })).toEqual({
    on: false,
  });
  expect(await read()).toBe(false);
  await until(() => prefs.get().some((p) => p.key === "background" && p.value === "off"));

  await w.tab.run(mail.api["app.background"], { input: { on: true } });
  expect(await read()).toBe(true);
});

test("Outlook: a source the box no longer has is a failed open", async () => {
  const w = await world();
  const all = w.box("all");
  w.world.rawFails = true;
  await w.signIn("microsoft");
  await until(() => all.rows().length === 2 && w.world.imap.includes("sources:11,12"));

  const failed = await w.tab.settle(mail.api["mail.open"], {
    input: { id: all.rows().find((r) => r.id.endsWith(":INBOX/12"))?.id ?? "", images: false },
  });
  expect(failed.status).toBe("failed");
  expect(w.world.imap).toContain("source:12");

  w.world.rawFails = false;
  const later = await w.open(all.rows().find((r) => r.id.endsWith(":INBOX/12"))?.id ?? "");
  expect(later.kind).toBe("message");
});

test("search: sender, subject and body words, as prefixes, across accounts; accents fold", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => w.world.requests.filter((r) => r.url.includes("format=raw")).length >= 2);
  await w.signIn("microsoft");
  await until(() => all.rows().length === 4 && w.world.imap.includes("sources:11,12"));
  await new Promise((r) => setTimeout(r, 50));

  const found = (q: string) => w.box(`search:${q}`);
  const ann = found("ann");
  await until(() => ann.rows().length === 1);
  expect(ann.rows()[0]?.id).toMatch(/:m1$/);
  const body = found("THERE");
  await until(() => body.rows().length === 1);
  expect(pids(body.rows())).toEqual(["m1"]);
  const imap = found("imap tw");
  await until(() => imap.rows().length === 1);
  expect(imap.rows()[0]?.id).toMatch(/:INBOX\/12$/);
  const folded = found("Ånn");
  await until(() => folded.rows().length === 1);

  const none = found("zzz");
  const blank = found(" ");
  await new Promise((r) => setTimeout(r, 50));
  expect(none.rows()).toEqual([]);
  expect(blank.rows()).toEqual([]);
});

test("fold: lower case, no accents, and đ as d", async () => {
  const w = await world();
  expect(w.server.run(foldText, { input: ["Hóa ĐƠN tháng", "plain"] })).toEqual([
    "hoa don thang",
    "plain",
  ]);
});

test("alias: a sent-from address or a +tag, never the primary or a stranger", async () => {
  const w = await world();
  const rcpt = (...text: string[]) => w.server.run(addressesOf, { input: text });
  const alias = (to: string) =>
    w.server.run(aliasOf, {
      input: { email: "Me@Mail.test", own: ["me@mail.test", "other@mail.test"], rcpt: to },
    });

  expect(rcpt('"Ann" <Ann@X.org>, bo@y.org', "ann@x.org")).toBe("ann@x.org,bo@y.org");
  expect(alias(rcpt("other@mail.test"))).toBe("other@mail.test");
  expect(alias(rcpt("me+news@mail.test"))).toBe("me+news@mail.test");
  expect(alias(rcpt("other@mail.test, me@mail.test"))).toBe("");
  expect(alias(rcpt("list@group.test"))).toBe("");
});

test("brief: the first lines of a mail, from its kept source; or gone", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const id = all.rows().find((r) => r.id.endsWith(":m2"))?.id ?? "";

  const out = await w.tab.run(mail.api["mail.brief"], { input: { id } });
  expect(out).toMatchObject({ kind: "brief", id, files: 0 });
  if (out.kind !== "brief") throw new Error("no brief");
  expect(out.text.length).toBeGreaterThan(0);
  expect(out.text).not.toContain("https://");
  expect(await w.tab.run(mail.api["mail.brief"], { input: { id: "g-0:zz" } })).toEqual({
    kind: "gone",
    id: "g-0:zz",
  });
});

test("thread page: a far mail's text only; a near mail's whole page, its images once trusted", async () => {
  const w = await world();
  const mime = new TextEncoder().encode(
    [
      "From: Ann <ann@shop.com>",
      "To: Bo <bo@example.com>",
      "Subject: Hi",
      "Content-Type: text/html; charset=utf-8",
      "",
      '<p>Hello   there <img src="https://shop.com/a.png"></p>',
    ].join("\r\n"),
  );
  const page = (full: boolean) =>
    w.server.run(threadPage, { input: { id: "g-1:x", mime, from: "ann@shop.com", full } });

  expect(await page(false)).toEqual({ text: "Hello there", srcdoc: "", to: [], cc: [] });
  const near = await page(true);
  expect(near).toMatchObject({ text: "Hello there", to: [{ address: "bo@example.com" }], cc: [] });
  expect(near.srcdoc).not.toContain("/api/img?");

  await w.tab.run(mail.api["image.trust"], { input: { domain: "shop.com", trust: true } });
  const trusted = await page(true);
  expect(trusted.srcdoc).toContain("Hello");
  expect(trusted.srcdoc).toContain("/api/img?");
});

test("peek: aimed, shown once the brief is back, moved, hidden", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const id = all.rows().find((r) => r.id.endsWith(":m1"))?.id ?? "";
  const place = { id, top: 10, left: 20 };

  expect(w.tab.run(aimPeek, { input: { id, on: false } })).toBe(420);
  expect(w.tab.run(aimPeek, { input: { id, on: false } })).toBe(-1);
  expect(await w.tab.run(showPeek, { input: place })).toBe("shown");
  expect(w.tab.resolve(peek)).toMatchObject({ id, top: 10, brief: { subject: "Hello there" } });
  expect(w.tab.run(aimPeek, { input: { id: "g-0:zz", on: false } })).toBe(60);
  expect(await w.tab.run(showPeek, { input: place })).toBe("moved");
  expect(await w.tab.run(showPeek, { input: { ...place, id: "g-0:zz" } })).toBe("none");
  expect(w.tab.run(hidePeek, {})).toBe("hid");
  expect(w.tab.run(hidePeek, {})).toBe("hidden");
});

test("faces: a site's icon for a company, kept; a drawn face for people and the unknown", async () => {
  const w = await world();
  const icons = () => w.world.requests.filter((r) => r.url.startsWith("https://shop.example"));

  const shop = await w.get("/api/face/news%40mail.shop.example?n=S");
  expect(shop.headers.get("content-type")).toBe("image/png");
  expect(icons().map((r) => new URL(r.url).pathname)).toEqual(["/", "/i.png"]);
  await w.get("/api/face/deals%40shop.example");
  expect(icons()).toHaveLength(2);

  const person = await w.get("/api/face/ann%40gmail.com?n=Ann");
  expect(person.headers.get("content-type")).toBe("image/svg+xml");
  expect(await person.text()).toContain(">A</text>");
  const unknown = await w.get("/api/face/bo%40nowhere.test?n=");
  expect(await unknown.text()).toContain(">B</text>");
  const account = await w.get("/api/face/me%40gmail.com?kind=account&p=google&n=me");
  expect(account.headers.get("content-type")).toBe("image/svg+xml");

  const draw = (address: string) => w.server.run(drawFace, { input: { address, name: "" } });
  expect(draw("a@x.org")).toBe(draw("A@x.org"));
  expect(draw("a@x.org")).not.toBe(draw("b@x.org"));
  expect(w.server.run(orgOf, { input: "mail.shop.com.vn" })).toBe("shop.com.vn");
  expect(w.server.run(orgOf, { input: "a.b.example.org" })).toBe("example.org");
});

test("folders: each provider's own, and a folder's mail once it is opened", async () => {
  const w = await world();
  const all = w.box("all");
  const seen = w.accounts();
  const reader = w.tab.resolve(mail.board.folders.where({}));
  reader.watch(() => undefined);
  const folders = () => reader.get().map((f) => `${f.account[0]}:${f.id}:${f.kind}`);
  await w.signIn("google");
  await until(() => folders().length === 4);
  expect(folders()).toEqual(["g:INBOX:inbox", "g:SENT:sent", "g:Label_1:label", "g:Label_2:label"]);

  await until(() => seen.list().length === 1);
  const gid = seen.list()[0]?.id ?? "";
  const pull = (box: string) => w.tab.run(mail.api["mail.pull"], { input: { box } });
  const sent = w.box(`${gid}~SENT`);
  expect(await pull(`${gid}~SENT`)).toEqual({ kind: "queued" });
  await until(() => sent.rows().length === 1);
  expect(sent.rows()[0]?.subject).toBe("Subject m6");
  expect(await pull(`${gid}~SENT`)).toEqual({ kind: "fresh" });
  expect(await pull(gid)).toEqual({ kind: "fresh" });
  expect(await pull("nobody~SENT")).toEqual({ kind: "gone", id: "nobody~SENT" });
  expect(await pull("search:x")).toEqual({ kind: "gone", id: "search:x" });
  expect(all.rows().some((r) => r.id.endsWith(":m6"))).toBe(false);

  await w.signIn("microsoft");
  await until(() => folders().length === 8);
  expect(folders().filter((f) => f.startsWith("m"))).toEqual([
    "m:INBOX:inbox",
    "m:Sent Items:sent",
    "m:Archive:archive",
    "m:Projects:label",
  ]);
  const mid =
    w
      .accounts()
      .list()
      .find((a) => a.provider === "microsoft")?.id ?? "";
  const outSent = w.box(`${mid}~Sent Items`);
  await pull(`${mid}~Sent Items`);
  await until(() => outSent.rows().length === 1);
  const id = outSent.rows()[0]?.id ?? "";
  expect(id).toBe(`${mid}:Sent Items/31`);
  expect((await w.open(id)).kind).toBe("message");
  expect(w.world.imap).toContain("source:31@Sent Items");

  const before = w.world.imap.filter((step) => step === "list@Sent Items").length;
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => w.world.imap.filter((step) => step === "list@Sent Items").length > before);
});

test("folder counts: unread from the provider for each shown folder; inbox and spam show unless hidden", async () => {
  const w = await world();
  const reader = w.tab.resolve(mail.board.folders.where({}));
  reader.watch(() => undefined);
  const folder = (account: string, id: string) =>
    reader.get().find((f) => f.account[0] === account && f.id === id);
  const counted = (account: string, id: string) => {
    const f = folder(account, id);
    return f ? `${f.shown ? "shown" : "hidden"} ${f.unread}/${f.total}` : "none";
  };
  const show = (account: string, id: string, on: boolean) =>
    w.tab.run(mail.api["folder.show"], { input: { account, id, on } });

  await w.signIn("gmail");
  await until(() => counted("t", "[Gmail]/Spam") === "shown 3/40");
  expect(counted("t", "INBOX")).toBe("shown 4/42");
  expect(counted("t", "[Gmail]/Trash")).toBe("hidden 0/0");
  expect(counted("t", "[Gmail]/Sent Mail")).toBe("hidden 0/0");

  await w.signIn("google");
  await until(() => counted("g", "INBOX") === "shown 7/120");
  expect(counted("g", "SENT")).toBe("hidden 0/0");
  const gid = folder("g", "INBOX")?.account ?? "";

  expect(await show(gid, "SENT", true)).toEqual({ kind: "shown", on: true });
  await until(() => counted("g", "SENT") === "shown 2/120");
  expect(await show(gid, "SENT", false)).toEqual({ kind: "shown", on: false });
  await until(() => counted("g", "SENT") === "hidden 2/120");
  expect(await show(gid, "INBOX", false)).toEqual({ kind: "fixed" });
  expect(await show(gid, "Nope", true)).toEqual({ kind: "gone", id: `${gid}~Nope` });

  await w.tab.run(mail.api["mail.mark"], { input: { id: `${gid}:m1`, unread: false } });
  await until(() => counted("g", "INBOX") === "shown 6/120");
  await w.tab.run(mail.api["mail.mark"], { input: { id: `${gid}:m1`, unread: false } });
  expect(counted("g", "INBOX")).toBe("shown 6/120");
  await w.tab.run(mail.api["mail.mark"], { input: { id: `${gid}:m1`, unread: true } });
  await until(() => counted("g", "INBOX") === "shown 7/120");
});

test("notifications: none for a first sync, one for one new message, one for many", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  await new Promise((r) => setTimeout(r, 50));
  expect(w.world.notes).toEqual([]);

  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => w.world.notes.length === 1);
  expect(w.world.notes[0]).toMatchObject({ title: "bo@example.org", body: "Subject m4" });

  await w.signIn("microsoft");
  await until(() => all.rows().length === 4);
  w.world.extra = 4;
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  await until(() => w.world.notes.length === 2);
  expect(w.world.notes[1]?.title).toBe("4 new in bo@outlook.com");
  expect(w.world.notes[1]?.body).toContain("+1 more");
  const none = await w.server.run(announce, { input: { account: "x", email: "x", rows: [] } });
  expect(none).toBe("none");
});

test("trusted senders: their images load by themselves, until the trust is taken back", async () => {
  const w = await world();
  const all = w.box("all");
  const trusted = w.tab.resolve(mail.board.trusted.where({}));
  trusted.watch(() => undefined);
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const id = all.rows().find((r) => r.id.endsWith(":m1"))?.id ?? "";

  const first = await w.open(id);
  expect(first).toMatchObject({ kind: "message", domain: "example.org", trusted: false });
  const trust = (on: boolean) =>
    w.tab.run(mail.api["image.trust"], { input: { domain: "Example.org", trust: on } });
  expect(await trust(true)).toEqual({ kind: "trusted" });
  await until(() => trusted.get().length === 1);
  expect(trusted.get()[0]?.domain).toBe("example.org");

  const again = await w.open(id);
  if (again.kind !== "message") throw new Error("not opened");
  expect(again.trusted).toBe(true);
  expect(again.srcdoc).toContain("/api/img?u=");

  expect(await trust(false)).toEqual({ kind: "untrusted" });
  await until(() => trusted.get().length === 0);
  const after = await w.open(id);
  if (after.kind !== "message") throw new Error("not opened");
  expect(after.srcdoc).toContain('data-blocked="1"');
});

test("mail actions on Gmail: labels change at Google, and the boxes follow", async () => {
  const w = await world();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const gid = all.rows()[0]?.account ?? "";
  const id = (pid: string) =>
    all.rows().find((r) => r.id.endsWith(`:${pid}`))?.id ?? `${gid}:${pid}`;
  const act = (target: string, action: MailAction, box = "all", to?: string) =>
    w.tab.run(mail.api["mail.act"], { input: { id: target, box, action, to } });
  const changes = async (pid: string) =>
    (await w.batches())
      .filter((b) => b.ids.includes(pid))
      .map((b) => [b.addLabelIds, b.removeLabelIds]);

  const m1 = id("m1");
  const m2 = id("m2");
  expect(await act(m1, "star")).toEqual({ kind: "done", action: "star" });
  await until(() => all.rows().find((r) => r.id === m1)?.starred === true);
  expect(await act(m1, "unstar")).toEqual({ kind: "done", action: "unstar" });
  await until(() => all.rows().find((r) => r.id === m1)?.starred === false);
  expect(await act(m1, "archive")).toEqual({ kind: "done", action: "archive" });
  await until(() => !all.rows().some((r) => r.id === m1));
  expect(await act(m2, "trash")).toEqual({ kind: "done", action: "trash" });
  await until(() => all.rows().length === 0);
  expect(await changes("m1")).toEqual([
    [["STARRED"], []],
    [[], ["STARRED"]],
    [[], ["INBOX"]],
  ]);
  expect(await changes("m2")).toEqual([[["TRASH"], []]]);

  const back = async () => {
    await w.tab.run(mail.api["mail.sync"], { input: {} });
    await until(() => all.rows().some((r) => r.id === m1));
  };
  await back();
  expect(await act(m1, "spam")).toEqual({ kind: "done", action: "spam" });
  await back();
  expect(await act(m1, "inbox", `${gid}~SPAM`)).toEqual({ kind: "done", action: "inbox" });
  await back();
  expect(await act(m1, "move", "all", "Label_1")).toEqual({ kind: "done", action: "move" });
  expect((await changes("m1")).slice(3)).toEqual([
    [["SPAM"], ["INBOX"]],
    [["INBOX"], ["SPAM", "TRASH"]],
    [["Label_1"], ["INBOX"]],
  ]);
  expect(await act(`${gid}:nope`, "archive")).toEqual({ kind: "gone", id: `${gid}:nope` });
});

test("mail actions on Outlook: flags and moves over IMAP, or unsupported", async () => {
  const w = await world();
  const all = w.box("all");
  const seen = w.accounts();
  const folders = w.tab.resolve(mail.board.folders.where({}));
  folders.watch(() => undefined);
  await w.signIn("microsoft");
  await until(() => all.rows().length === 2 && folders.get().length === 4);
  const mid = seen.list()[0]?.id ?? "";
  const one = `${mid}:INBOX/11`;
  const two = `${mid}:INBOX/12`;
  const act = (target: string, action: MailAction, to?: string) =>
    w.tab.run(mail.api["mail.act"], { input: { id: target, box: mid, action, to } });

  expect(await act(one, "star")).toEqual({ kind: "done", action: "star" });
  expect(await act(one, "unstar")).toEqual({ kind: "done", action: "unstar" });
  expect(await act(one, "trash")).toEqual({ kind: "unsupported", action: "trash" });
  expect(await act(one, "archive")).toEqual({ kind: "done", action: "archive" });
  await until(() => !all.rows().some((r) => r.id === one));
  expect(await act(two, "move", "Projects")).toEqual({ kind: "done", action: "move" });
  await until(() => all.rows().length === 0);
  expect(w.world.imap.filter((s) => s.startsWith("flagged") || s.startsWith("move"))).toEqual([
    "flagged:11:true",
    "flagged:11:false",
    "move:11>Archive",
    "move:12>Projects",
  ]);
});

test("the root: the app opens at the inbox; a sign-in with no address is refused", async () => {
  const w = await world();
  const home = await w.get("/");
  expect(home.status).toBe(302);
  expect(home.headers.get("location")).toBe("http://127.0.0.1:6245/box/all");

  w.world.noIdentity = true;
  expect((await w.signIn("microsoft")).back.status).toBe(400);
});

test("tokens: an old access token is refreshed; Outlook turns its refresh token", async () => {
  const clock = makeTestClock({ now: Date.UTC(2026, 10, 27) });
  const w = await world({ clock });
  const seen = w.accounts();
  await w.signIn("microsoft");
  await w.signIn("google");
  await w.signIn("gmail");
  await until(() => seen.list().length === 3 && seen.list().every((a) => a.syncedAt > 0));

  clock.advance(2 * 3600_000);
  w.world.noRefresh = true;
  await w.tab.run(mail.api["mail.sync"], { input: {} });
  const grants = () => w.world.requests.filter((r) => r.url.includes("token")).length;
  await until(() => grants() >= 6);
  expect(grants()).toBeGreaterThanOrEqual(6);
  const gmailAccount = seen.list().find((a) => a.provider === "gmail")?.id ?? "";
  expect(w.kept.get(`refresh:${gmailAccount}`)).toBe("t-rt");
  const outlook = seen.list().find((a) => a.provider === "microsoft")?.id ?? "";
  expect(w.kept.get(`refresh:${outlook}`)).toBe("m-rt");
});

test("sign-in that cannot go on: no code, a bad or old state, no refresh token, no app", async () => {
  const clock = makeTestClock({ now: Date.UTC(2026, 10, 27) });
  const w = await world({ clock });
  expect((await w.get("/oauth/callback?error=access_denied")).status).toBe(400);
  expect(await (await w.get("/oauth/callback?error=access_denied")).text()).toContain(
    "access_denied",
  );
  expect((await w.get("/oauth/callback?code=x&state=nope")).status).toBe(400);

  const start = await w.get("/oauth/start/google");
  const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
  clock.advance(11 * 60_000);
  expect((await w.get(`/oauth/callback?code=x&state=${state}`)).status).toBe(400);

  w.world.noRefresh = true;
  expect((await w.signIn("google")).back.status).toBe(400);
  expect((await w.signIn("microsoft")).back.status).toBe(400);
  expect((await w.signIn("gmail")).back.status).toBe(400);

  const bare = await world({ clients: "none" });
  expect((await bare.get("/oauth/start/google")).status).toBe(501);
  expect((await bare.get("/oauth/start/microsoft")).status).toBe(501);
});

test("remove: the account, its mail and its tokens go; a second remove is gone", async () => {
  const w = await world();
  const seen = w.accounts();
  const all = w.box("all");
  await w.signIn("google");
  await until(() => all.rows().length === 2);
  const id = seen.list()[0]?.id ?? "";

  expect(await w.tab.run(mail.api["account.remove"], { input: { id } })).toEqual({
    kind: "removed",
  });
  await until(() => all.rows().length === 0 && seen.list().length === 0);
  expect(w.kept.size).toBe(0);
  expect(await w.tab.run(mail.api["account.remove"], { input: { id } })).toEqual({
    kind: "gone",
    id,
  });
});

test("the loop syncs by itself", async () => {
  const w = await world({ syncEvery: 30 });
  const seen = w.accounts();
  await w.signIn("google");
  await until(() => seen.list()[0]?.syncedAt !== 0);

  await until(() => w.world.requests.filter((r) => r.url.includes("/history")).length >= 2, 4000);
});
