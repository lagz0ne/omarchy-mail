import { makeTestClock } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import {
  chooseLink,
  followLink,
  hideLinkMenu,
  linkGesture,
  linkMenu,
  rememberLink,
} from "@/mail/links";
import {
  arrive,
  codeIn,
  findsOf,
  loadRoutes,
  loadTargets,
  matchRoute,
  putRoute,
  signinIn,
  verified,
} from "@/mail/route.server";
import { keepSource } from "@/mail/source.server";
import { applySync, saveFolders } from "@/mail/store.server";

import { boot } from "./support/mail-world";

const now = Date.UTC(2026, 11, 8, 2, 0);
const edgeState = "/home/me/.config/microsoft-edge/Local State";

const localState = JSON.stringify({
  profile: {
    info_cache: {
      "Profile 1": { name: "Work", user_name: "" },
      Default: { name: "Personal", user_name: "me@example.com" },
    },
  },
});

let close: (() => Promise<void>) | undefined;

afterEach(async () => {
  await close?.();
  close = undefined;
});

const made = async () => {
  const clock = makeTestClock({ now });
  const w = await boot({ clock });
  close = w.close;

  w.world.localState[edgeState] = localState;
  return { w, clock };
};

const encode = (lines: readonly string[]) => new TextEncoder().encode(lines.join("\r\n"));

const auth =
  "Authentication-Results: mx.microsoft.com 1; spf=pass; dkim=pass header.d=mail.anthropic.com;dmarc=pass action=none";

const signinMime = (results = auth) =>
  encode([
    results,
    "From: Anthropic <no-reply-x1@mail.anthropic.com>",
    "To: me@example.com",
    "Subject: Your secure link to Claude is here",
    "Content-Type: text/html; charset=utf-8",
    "",
    '<p>Sign in to Claude</p><a href="https://claude.ai/magic-link#abc&amp;x=1">Sign in</a>',
    '<a href="https://anthropic.com/help">Help</a>',
  ]);

const codeMime = (results: string) =>
  encode([
    results,
    "From: Link <notifications@link.com>",
    "To: me@example.com",
    "Subject: Your Link verification code: 807 301",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Verification code",
    "This code will expire in 10 minutes.",
    "807301",
  ]);

const row = (pid: string, fromAddr: string, date: number) => ({
  pid,
  thread: pid,
  fromName: "",
  fromAddr,
  subject: "s",
  snippet: "",
  date,
  unread: true,
  starred: false,
  attach: false,
  rcpt: "",
});

const seed = async (
  w: Awaited<ReturnType<typeof boot>>,
  rows: readonly ReturnType<typeof row>[],
) => {
  const out = w.server.run(applySync, {
    input: { account: "acc", folder: "INBOX", full: false, rows: [...rows], removed: [] },
  });
  expect(out.count).toBe(rows.length);
};

test("targets: the system browser first, then each installed browser's profiles", async () => {
  const { w } = await made();
  const all = await w.server.run(loadTargets, { input: {} });
  expect(all).toEqual([
    { id: "system", browser: "System default", profile: "", email: "" },
    { id: "edge/Default", browser: "Edge", profile: "Personal", email: "me@example.com" },
    { id: "edge/Profile 1", browser: "Edge", profile: "Work", email: "" },
  ]);

  w.world.localState["/home/me/.mozilla/firefox/profiles.ini"] = [
    "[General]",
    "StartWithLastProfile=1",
    "[Profile1]",
    "Name=work",
    "Path=abc.work",
    "[Profile0]",
    "Name=default-release",
    "Default=1",
    "[Install4F96D1932A9F858E]",
    "Default=abc.work",
  ].join("\n");
  const withFox = await w.server.run(loadTargets, { input: {} });
  expect(withFox.slice(3).map((t) => t.id)).toEqual(["firefox/default-release", "firefox/work"]);
  expect(
    await w.tab.run(mail.api["link.open"], {
      input: { url: "https://a.b/", id: "", target: "firefox/work", remember: "none" },
    }),
  ).toMatchObject({ kind: "opened" });
  expect(w.world.opened.at(-1)).toBe("firefox -P work https://a.b/");

  w.world.localState[edgeState] = "{broken";
  w.world.localState["/home/me/.mozilla/firefox/profiles.ini"] = "";
  expect(await w.server.run(loadTargets, { input: {} })).toHaveLength(1);
});

test("link: the system browser by default, a remembered choice after, the most exact rule wins", async () => {
  const { w } = await made();
  await seed(w, [row("p1", "no-reply-x1@mail.anthropic.com", now)]);
  const open = (input: { url: string; target?: string; remember?: "none" | "host" | "sender" }) =>
    w.tab.run(mail.api["link.open"], { input: { id: "acc:p1", ...input } });

  expect(await open({ url: "javascript:alert(1)" })).toEqual({ kind: "refused" });
  expect(await open({ url: "https://claude.ai/x" })).toEqual({
    kind: "opened",
    target: "system",
    how: "default",
  });
  expect(w.world.opened.at(-1)).toBe("xdg-open https://claude.ai/x");

  expect(
    await open({ url: "https://claude.ai/x", target: "edge/Profile 1", remember: "host" }),
  ).toEqual({ kind: "opened", target: "edge/Profile 1", how: "chosen" });
  expect(w.world.opened.at(-1)).toBe(
    "microsoft-edge-stable --profile-directory=Profile 1 https://claude.ai/x",
  );
  expect(await open({ url: "https://www.claude.ai/y" })).toMatchObject({
    target: "edge/Profile 1",
    how: "route",
  });

  await open({ url: "https://docs.anthropic.com/", target: "edge/Default", remember: "sender" });
  expect(await open({ url: "https://news.site/" })).toMatchObject({ target: "edge/Default" });
  expect(await open({ url: "https://claude.ai/z" })).toMatchObject({ target: "edge/Profile 1" });

  await open({ url: "https://once.site/", target: "edge/Profile 1" });
  const routes = w.server.run(loadRoutes, { input: {} });
  expect(routes.map((r) => r.id).toSorted()).toEqual([
    "link|mail.anthropic.com|",
    "link||claude.ai",
  ]);
  expect(routes.find((r) => r.host === "claude.ai")?.hits).toBe(2);

  expect(await open({ url: "https://x.org/", target: "chrome/Default" })).toMatchObject({
    kind: "opened",
  });
  expect(w.world.opened.at(-1)).toBe("xdg-open https://x.org/");
});

test("grants: codes and sign-in links act only for a sender you named, never for every sender", async () => {
  const { w } = await made();
  for (const kind of ["code", "signin"] as const) {
    expect(
      await w.tab.run(mail.api["route.set"], { input: { kind, who: " ", host: "", target: "" } }),
    ).toEqual({ kind: "refused", reason: "no-sender" });
  }

  w.server.run(putRoute, {
    input: { kind: "signin", who: "", host: "claude.ai", target: "edge/Default", at: 1 },
  });
  const match = (kind: "signin" | "link", from: string) =>
    w.server.run(matchRoute, { input: { kind, from, host: "claude.ai" } });
  expect(match("signin", "x@mail.anthropic.com")).toBeNull();

  w.server.run(putRoute, {
    input: { kind: "signin", who: "anthropic.com", host: "", target: "edge/Default", at: 2 },
  });
  expect(match("signin", "x@mail.anthropic.com")?.id).toBe("signin|anthropic.com|");
  expect(match("signin", "x@other.com")).toBeNull();

  w.server.run(putRoute, {
    input: { kind: "link", who: "", host: "claude.ai", target: "edge/Default", at: 3 },
  });
  expect(match("link", "x@other.com")?.id).toBe("link||claude.ai");
});

test("rules: set, a default for every link, dropped, or gone", async () => {
  const { w } = await made();
  const set = await w.tab.run(mail.api["route.set"], {
    input: { kind: "link", who: "", host: "", target: "edge/Default" },
  });
  expect(set).toEqual({ kind: "set", id: "link||" });
  expect(
    await w.tab.run(mail.api["link.open"], {
      input: { url: "https://a.b/", id: "", remember: "none" },
    }),
  ).toEqual({ kind: "opened", target: "edge/Default", how: "default" });

  expect(await w.tab.run(mail.api["route.drop"], { input: { id: "link||" } })).toEqual({
    kind: "dropped",
  });
  expect(await w.tab.run(mail.api["route.drop"], { input: { id: "link||" } })).toEqual({
    kind: "gone",
    id: "link||",
  });
});

test("copy: a code goes to the clipboard, or says no clipboard tool is there", async () => {
  const { w } = await made();
  expect(await w.tab.run(mail.api["code.copy"], { input: { code: "807301" } })).toEqual({
    kind: "copied",
  });
  expect(w.world.copied).toEqual(["807301"]);

  w.world.clipboard = false;
  expect(await w.tab.run(mail.api["code.copy"], { input: { code: "1234" } })).toEqual({
    kind: "unavailable",
  });
});

test("codes: found near a code word, in the subject or the lines after; dates are not codes", async () => {
  const { w } = await made();
  const code = (subject: string, text: string) =>
    w.server.run(codeIn, { input: { subject, text } });

  expect(code("Your Link verification code: 807 301", "")).toBe("807301");
  expect(code("[GitHub] Please verify your device", "Verification code: 686101")).toBe("686101");
  expect(code("Sign in", "Your code\n\nAB12-CD34")).toBe("AB12-CD34");
  expect(code("Mã OTP", "Mã xác nhận của bạn là 4821")).toBe("4821");
  expect(code("Ihr Code", "Bestätigungscode: 553 102")).toBe("553102");
  expect(code("認証コード", "認証コードは 9921 です")).toBe("9921");
  expect(code("Votre code", "Code de vérification : 77AB-12CD")).toBe("77AB-12CD");
  expect(code("Your code", "© 2026 Shop")).toBe("");
  expect(code("Weekly news", "We shipped 120000 lines")).toBe("");
});

test("sign-in links: the button of a sign-in mail, never help or unsubscribe", async () => {
  const { w } = await made();
  const link = (subject: string, html: string) =>
    w.server.run(signinIn, { input: { subject, text: "", html } });

  expect(link("Your secure link", '<a href="https://claude.ai/m#a&amp;b">Sign in</a>')).toEqual({
    url: "https://claude.ai/m#a&b",
    host: "claude.ai",
    text: "Sign in",
  });
  expect(link("Newsletter", '<a href="https://claude.ai/m">Sign in</a>')).toBeNull();
  expect(
    link("Log in", '<a href="https://x.io/unsubscribe">Log in</a><a href="http://x.io">Log in</a>'),
  ).toBeNull();
  expect(link("Log in", '<a href="https://x.io/a">Read more</a>')).toBeNull();
  expect(link("Log in", '<a href="https://[bad">Log in</a>')).toBeNull();
  expect(
    link("Connexion à votre compte", '<a href="https://x.fr/m">Se connecter</a>'),
  ).toMatchObject({ host: "x.fr" });
  expect(link("ログインリンク", '<a href="https://x.jp/m">ログイン</a>')).toMatchObject({
    host: "x.jp",
  });

  const finds = await w.server.run(findsOf, { input: { mime: signinMime() } });
  expect(finds).toMatchObject({ who: "mail.anthropic.com", code: "", link: { host: "claude.ai" } });
});

test("verified: DMARC passes, or DKIM signed by the sender's own domain", async () => {
  const { w } = await made();
  const check = (head: string, domain: string) =>
    w.server.run(verified, { input: { mime: encode([head, "From: a@b", "", "x"]), domain } });

  expect(check(auth, "mail.anthropic.com")).toBe(true);
  expect(
    check(
      "Authentication-Results: mx.google.com;\r\n dkim=pass header.i=@link.com header.d=link.com",
      "link.com",
    ),
  ).toBe(true);
  expect(
    check(
      "Authentication-Results: mx.google.com; dkim=pass header.d=evil.io; dmarc=fail",
      "link.com",
    ),
  ).toBe(false);
  expect(check("X-Other: 1", "link.com")).toBe(false);
  expect(
    check("Authentication-Results: mx; dkim=pass header.d=evil.co.uk; dmarc=none", "bank.co.uk"),
  ).toBe(false);
  expect(
    check("Authentication-Results: mx; dkim=pass header.d=bank.co.uk", "mail.bank.co.uk"),
  ).toBe(true);
  expect(check("Authentication-Results: mx; dkim=pass header.d=uk", "bank.co.uk")).toBe(false);
});

test("arrival: a fresh, verified mail from a learned sender copies its code and opens its link once", async () => {
  const { w, clock } = await made();
  await seed(w, [
    row("c1", "notifications@link.com", now),
    row("s1", "no-reply-x1@mail.anthropic.com", now),
    row("s2", "no-reply-x2@mail.anthropic.com", now),
    row("u1", "notifications@link.com", now),
    row("old", "notifications@link.com", now - 3_600_000),
  ]);
  const go = (pid: string, mime: Uint8Array) =>
    w.server.run(arrive, { input: { account: "acc", pid, mime } });

  expect(await go("nope", codeMime(auth))).toBe("none");
  expect(await go("c1", codeMime(auth))).toBe("none");

  await w.tab.run(mail.api["route.set"], {
    input: { kind: "code", who: "link.com", host: "", target: "" },
  });
  await w.tab.run(mail.api["route.set"], {
    input: {
      kind: "signin",
      who: "mail.anthropic.com",
      host: "claude.ai",
      target: "edge/Profile 1",
    },
  });

  expect(await go("old", codeMime(auth))).toBe("stale");
  expect(await go("c1", encode(["From: notifications@link.com", "Subject: hi", "", "hello"]))).toBe(
    "none",
  );
  expect(await go("c1", codeMime("Authentication-Results: x; dkim=pass header.d=link.com"))).toBe(
    "copied",
  );
  expect(w.world.copied).toEqual(["807301"]);
  expect(w.world.notes.at(-1)?.title).toBe("Code 807301 copied");
  expect(await go("c1", codeMime(auth))).toBe("done");

  await w.server.run(keepSource, { input: { account: "acc", pid: "s1", mime: signinMime() } });
  expect(w.world.opened.at(-1)).toBe(
    "microsoft-edge-stable --profile-directory=Profile 1 https://claude.ai/magic-link#abc&x=1",
  );
  expect(w.world.notes.at(-1)?.body).toBe("Opened in Edge · Work");

  expect(await go("u1", codeMime("Authentication-Results: x; dmarc=fail"))).toBe("unverified");
  expect(w.world.copied).toHaveLength(1);

  await w.tab.run(mail.api["route.set"], {
    input: { kind: "code", who: "mail.anthropic.com", host: "", target: "" },
  });
  const both = encode([
    auth,
    "From: no-reply-x2@mail.anthropic.com",
    "Subject: Sign in to Claude",
    "Content-Type: text/html",
    "",
    '<p>Your login code is 551234</p><a href="https://claude.ai/m">Log in</a>',
  ]);
  expect(await go("s2", both)).toBe("both");
  expect(w.world.copied.at(-1)).toBe("551234");

  const junk = w.server.run(applySync, {
    input: {
      account: "acc",
      folder: "Junk",
      full: false,
      rows: [row("j1", "notifications@link.com", now)],
      removed: [],
    },
  });
  expect(junk.count).toBe(1);
  w.server.run(saveFolders, {
    input: { account: "acc", folders: [{ id: "Junk", name: "Junk", kind: "spam" }] },
  });
  expect(await go("j1", codeMime(auth))).toBe("skipped");

  w.world.clipboard = false;
  await seed(w, [row("c2", "notifications@link.com", now)]);
  expect(await go("c2", codeMime(auth))).toBe("copied");
  expect(w.world.notes.at(-1)?.title).toBe("Code 807301");

  clock.advance(1);
  const routes = w.server.run(loadRoutes, { input: {} });
  expect(routes.find((r) => r.kind === "signin")?.hits).toBe(2);
});

test("page: a click follows the link, shift or right click opens the menu, a choice closes it", async () => {
  const { w } = await made();
  const gesture = (type: "click" | "auxclick" | "contextmenu", button = 0, shift = false) =>
    w.tab.run(linkGesture, {
      input: { type, button, shift, url: "https://claude.ai/a", text: "a", id: "", x: 4, y: 8 },
    });

  expect(w.tab.run(hideLinkMenu)).toBe(false);
  expect(await w.tab.run(chooseLink, { input: { target: "system", remember: "none" } })).toBe(
    "shut",
  );
  expect(w.tab.run(rememberLink, { input: "sender" })).toBe("sender");

  expect(await gesture("click")).toBe("opened");
  expect(w.world.opened.at(-1)).toBe("xdg-open https://claude.ai/a");
  expect(await gesture("auxclick", 1)).toBe("opened");
  expect(await gesture("auxclick", 2)).toBe("none");
  expect(await w.tab.run(followLink, { input: { url: "file:///etc", id: "" } })).toBe("refused");

  expect(await gesture("click", 0, true)).toBe("https://claude.ai/a");
  expect(w.tab.run(hideLinkMenu)).toBe(true);
  expect(await gesture("contextmenu", 2)).toBe("https://claude.ai/a");
  expect(w.tab.resolve(linkMenu)).toMatchObject({ x: 4, y: 8 });
  expect(
    await w.tab.run(chooseLink, { input: { target: "edge/Profile 1", remember: "host" } }),
  ).toBe("opened");
  expect(w.tab.resolve(linkMenu).url).toBe("");
  expect(w.world.opened.at(-1)).toBe(
    "microsoft-edge-stable --profile-directory=Profile 1 https://claude.ai/a",
  );
});
