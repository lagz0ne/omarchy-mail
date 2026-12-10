import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import type { Recipe } from "@/mail/contract";
import { linkGesture, pickSelection } from "@/mail/links";
import { codeBy, linkBy, loadRecipes, subjectCue } from "@/mail/recipe.server";
import { findsOf } from "@/mail/route.server";
import { applySync, keepRaw } from "@/mail/store.server";
import {
  closeRecipe,
  picking,
  pickInMail,
  recipeDraft,
  refineRecipe,
  saveDraftRecipe,
  startPicking,
  stopPicking,
} from "@/mail/teach";

import { boot } from "./support/mail-world";

const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const made = async () => {
  const w = await boot();
  closers.push(w.close);
  return w;
};

const encode = (lines: readonly string[]) => new TextEncoder().encode(lines.join("\r\n"));

const github = (code: string) =>
  encode([
    "From: GitHub <noreply@github.com>",
    "Subject: [GitHub] Please verify your device",
    "Content-Type: text/plain",
    "",
    "A sign in attempt requires further verification.",
    `Verification code: ${code}`,
  ]);

const shop = encode([
  "From: Shop <deals@shop.example>",
  "Subject: Your code for 20% off",
  "Content-Type: text/plain",
  "",
  "Use code DEAL1212 at checkout",
]);

const recipe = (over: Partial<Recipe>): Recipe => ({
  id: "mine.test",
  name: "Test",
  kind: "code",
  from: ["github.com"],
  subject: "",
  host: [],
  text: "",
  after: "",
  pattern: "",
  ...over,
});

const keep = async (
  w: Awaited<ReturnType<typeof made>>,
  pid: string,
  subject: string,
  date: number,
  mime: Uint8Array,
) => {
  const row = {
    pid,
    thread: pid,
    fromName: "",
    fromAddr: "noreply@github.com",
    subject,
    snippet: "",
    date,
    unread: false,
    starred: false,
    attach: false,
    rcpt: "",
  };
  const out = w.server.run(applySync, {
    input: { account: "acc", folder: "INBOX", full: false, rows: [row], removed: [] },
  });
  expect(out.count).toBe(1);
  w.server.run(keepRaw, { input: { account: "acc", pid, mime } });
};

test("recipes: the built-in list, and one of yours replaces a built-in of the same id", async () => {
  const w = await made();
  const all = w.server.run(loadRecipes, { input: {} });
  expect(all.map((r) => r.id)).toContain("github.device");
  expect(all.every((r) => r.source === "builtin")).toBe(true);

  const mine = recipe({ id: "github.device", name: "My GitHub" });
  expect(await w.tab.run(mail.api["recipe.save"], { input: mine })).toEqual({
    kind: "saved",
    id: "github.device",
  });
  const after = w.server.run(loadRecipes, { input: {} });
  expect(after.filter((r) => r.id === "github.device")).toMatchObject([
    { name: "My GitHub", source: "mine" },
  ]);

  expect(await w.tab.run(mail.api["recipe.drop"], { input: { id: "github.device" } })).toEqual({
    kind: "dropped",
  });
  expect(await w.tab.run(mail.api["recipe.drop"], { input: { id: "github.device" } })).toEqual({
    kind: "gone",
    id: "github.device",
  });
});

test("finds: a recipe names itself, a silencing recipe hushes the guess, others are guessed", async () => {
  const w = await made();
  expect(await w.server.run(findsOf, { input: { mime: github("686101") } })).toMatchObject({
    code: "686101",
    codeBy: "GitHub device code",
  });
  expect(await w.server.run(findsOf, { input: { mime: shop } })).toMatchObject({
    code: "DEAL1212",
    codeBy: "",
  });

  await w.tab.run(mail.api["recipe.save"], {
    input: recipe({ id: "mine.shop", name: "Shop", kind: "none", from: ["shop.example"] }),
  });
  expect(await w.server.run(findsOf, { input: { mime: shop } })).toMatchObject({
    code: "",
    link: null,
  });
});

test("extract: a code after its label in its shape; a link to its site with its words", async () => {
  const w = await made();
  const code = (over: Partial<Recipe>, text: string) =>
    w.server.run(codeBy, { input: { recipe: recipe(over), subject: "", text } });

  expect(code({ after: "code is", pattern: "\\d{3} \\d{3}" }, "Your code is 123 456 ok")).toBe(
    "123456",
  );
  expect(code({ after: "missing" }, "code 123456")).toBe("");
  expect(code({ pattern: "[" }, "code 123456")).toBe("");
  expect(code({}, "token AB12-CD34")).toBe("AB12-CD34");

  const html =
    '<a href="https://help.x.io/">Sign in help</a><a href="https://app.x.io/m?t=1">Sign in</a>';
  const link = (over: Partial<Recipe>) =>
    w.server.run(linkBy, { input: { recipe: recipe({ kind: "link", ...over }), html } });
  expect(link({ host: ["app.x.io"] })).toMatchObject({ host: "app.x.io", text: "Sign in" });
  expect(link({ text: "help" })).toMatchObject({ host: "help.x.io" });
  expect(link({ host: ["other.io"] })).toBeNull();
});

test("helper: pick a code or a link in a mail, try the draft on the sender's mail, save it", async () => {
  const w = await made();
  await keep(w, "g1", "[GitHub] Please verify your device", 3, github("686101"));
  await keep(w, "g2", "[GitHub] Please verify your device", 2, github("112233"));
  await keep(
    w,
    "g3",
    "[GitHub] Your weekly digest",
    1,
    encode(["From: noreply@github.com", "", "news"]),
  );

  expect(w.tab.run(startPicking, { input: { id: "acc:g1" } })).toBe("acc:g1");
  expect(await w.tab.run(pickSelection, { input: { id: "acc:zz", value: "1", before: "" } })).toBe(
    "none",
  );
  expect(await w.tab.run(pickSelection, { input: { id: "acc:g1", value: " ", before: "" } })).toBe(
    "none",
  );
  expect(
    await w.tab.run(pickSelection, {
      input: {
        id: "acc:g1",
        value: "686101",
        before: "further verification.\nVerification code: ",
      },
    }),
  ).toBe("draft");
  expect(w.tab.resolve(picking)).toBe("");

  const draft = w.tab.resolve(recipeDraft);
  expect(draft.recipe).toMatchObject({
    id: "mine.github.com.code",
    kind: "code",
    from: ["github.com"],
    subject: "[github] please verify your device",
    after: "verification code",
    pattern: "\\d{6}",
  });
  expect(draft.tried).toMatchObject({ total: 2, matched: 2 });
  expect(draft.tried?.rows.map((r) => r.value)).toEqual(["686101", "112233"]);

  const wide = { ...draft.recipe, subject: "" };
  expect(await w.tab.run(refineRecipe, { input: recipe(wide) })).toBe(2);
  expect(w.tab.resolve(recipeDraft).tried?.rows.map((r) => r.value)).toEqual([
    "686101",
    "112233",
    "",
  ]);

  const narrow = { ...draft.recipe, subject: "verify your device" };
  const first = w.tab.run(refineRecipe, { input: recipe(narrow) });
  const second = w.tab.run(refineRecipe, { input: recipe({ ...narrow, kind: "none" }) });
  expect(await first).toBe("stale");
  expect(await second).toBe(2);
  expect(w.tab.resolve(recipeDraft).tried?.rows.map((r) => r.value)).toEqual([
    "silenced",
    "silenced",
  ]);

  expect(w.tab.run(closeRecipe)).toBe(true);
  expect(w.tab.run(closeRecipe)).toBe(false);

  w.tab.run(startPicking, { input: { id: "acc:g1" } });
  expect(w.tab.run(stopPicking)).toBe(true);
  expect(w.tab.run(stopPicking)).toBe(false);

  w.tab.run(startPicking, { input: { id: "acc:g1" } });
  const gesture = await w.tab.run(linkGesture, {
    input: {
      type: "click",
      button: 0,
      shift: false,
      url: "https://github.com/login/device",
      text: "Verify device",
      id: "acc:g1",
      x: 0,
      y: 0,
    },
  });
  expect(gesture).toBe("draft");
  expect(w.tab.resolve(recipeDraft).recipe).toMatchObject({
    kind: "link",
    host: ["github.com"],
    text: "verify device",
  });

  const id = await w.tab.run(saveDraftRecipe, {
    input: recipe({ id: "mine.github.link", kind: "link", host: ["github.com"] }),
  });
  expect(id).toBe("mine.github.link");
  expect(w.tab.resolve(recipeDraft).recipe).toBeNull();

  expect(
    await w.tab.run(pickInMail, {
      input: { id: "acc:nope", pick: { kind: "code", value: "1", before: "" } },
    }),
  ).toBe("gone");
});

test("subject cue: the subject before its first digit, without the code or end marks", async () => {
  const w = await made();
  const cue = (subject: string, value: string) =>
    w.server.run(subjectCue, { input: { subject, value } });
  expect(cue("Your Vercel security code: 459149", "459149")).toBe("your vercel security code");
  expect(cue("ABC-123 is your code", "ABC-123")).toBe("is your code");
  expect(cue("[GitHub] Please verify your device", "")).toBe("[github] please verify your device");
});

test("import: a list or an object of recipes; bad ones are counted, not saved", async () => {
  const w = await made();
  const good = recipe({ id: "mine.one" });
  const run = (text: string) => w.tab.run(mail.api["recipe.import"], { input: { text } });

  expect(await run(JSON.stringify({ recipes: [good, { id: "x" }] }))).toEqual({
    kind: "imported",
    saved: 1,
    skipped: 1,
  });
  expect(await run(JSON.stringify([{ ...good, id: "mine.two" }]))).toEqual({
    kind: "imported",
    saved: 1,
    skipped: 0,
  });
  expect(await run("not json")).toEqual({ kind: "imported", saved: 0, skipped: 0 });
  const mine = w.server.run(loadRecipes, { input: {} }).filter((r) => r.source === "mine");
  expect(mine.map((r) => r.id).toSorted()).toEqual(["mine.one", "mine.two"]);
});
