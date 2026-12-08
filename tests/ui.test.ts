import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import {
  accountOrder,
  editFolders,
  foldersEdited,
  arm,
  armed,
  draft,
  startDraft,
  editDraft,
  closeDraft,
  beginSend,
  endSend,
  setStacked,
  stacked,
  look,
  tryLook,
  grouping,
  setGrouping,
  layout,
  moveAccount,
  saveOrder,
  leave,
  railOpen,
  saveLayout,
  shutAccounts,
  toggleAccount,
  toggleRail,
  ui,
} from "@/ui";
import { groups } from "@/ui/group";

test("the sidebar opens as it was left, and a toggle is remembered", async () => {
  const kept = new Map<string, string>([["mail.rail", "closed"]]);
  const memory = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;

  expect(app.resolve(railOpen)).toBe(false);
  expect(await app.run(toggleRail)).toBe(true);
  expect(kept.get("mail.rail")).toBe("open");
  expect(await app.run(toggleRail)).toBe(false);
  expect(kept.get("mail.rail")).toBe("closed");
  await app.close();

  const fresh = await createScope({ capsules: [exits({ file: process.env.TINKER_EXITS }), ui()] })
    .ready;
  expect(fresh.resolve(railOpen)).toBe(true);
  expect(await fresh.run(toggleRail)).toBe(false);
  await fresh.close();
});

test("an account's folders fold and unfold, remembered; a broken memory is ignored", async () => {
  const kept = new Map<string, string>([["mail.shut", "not json"]]);
  const memory = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;

  expect(app.resolve(shutAccounts)).toEqual([]);
  expect(app.run(toggleAccount, { input: { id: "g-1" } })).toBe(false);
  expect(app.resolve(shutAccounts)).toEqual(["g-1"]);
  expect(kept.get("mail.shut")).toBe('["g-1"]');
  await app.close();

  const again = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(again.resolve(shutAccounts)).toEqual(["g-1"]);
  expect(again.run(toggleAccount, { input: { id: "g-1" } })).toBe(true);
  expect(again.resolve(shutAccounts)).toEqual([]);
  await again.close();
});

test("one account's folder list is edited at a time; asking again closes it", async () => {
  const app = await createScope({ capsules: [exits({ file: process.env.TINKER_EXITS }), ui()] })
    .ready;

  expect(app.resolve(foldersEdited)).toBe("");
  expect(app.run(editFolders, { input: { account: "g-1" } })).toBe("g-1");
  expect(app.run(editFolders, { input: { account: "m-1" } })).toBe("m-1");
  expect(app.resolve(foldersEdited)).toBe("m-1");
  expect(app.run(editFolders, { input: { account: "m-1" } })).toBe("");

  expect(app.resolve(armed)).toBe("");
  expect(app.run(arm, { input: { key: "/Today" } })).toBe("/Today");
  expect(app.resolve(armed)).toBe("/Today");
  expect(app.run(arm, { input: { key: "" } })).toBe("");
  expect(app.resolve(armed)).toBe("");
  await app.close();
});

test("a reply draft is a state machine: one send at a time, no edits or close while sending", async () => {
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui()],
  }).ready;
  const open = (subject: string, reply = "g:m1") =>
    app.run(startDraft, {
      input: { mode: "reply", account: "g", reply, to: "ann@x.org", cc: "", subject },
    });
  const phase = () => app.resolve(draft).phase;

  expect(app.run(beginSend)).toBeNull();
  expect(open("Hello")).toMatchObject({ phase: "editing", subject: "Re: Hello", text: "" });
  const key = app.resolve(draft).key;
  expect(key.length).toBeGreaterThan(8);
  expect(app.run(editDraft, { input: { text: "Hi Ann" } })).toMatchObject({ text: "Hi Ann" });
  expect(open("Hello")).toMatchObject({ text: "Hi Ann", key });

  expect(app.run(beginSend)).toMatchObject({ phase: "sending" });
  expect(app.run(beginSend)).toBeNull();
  expect(app.run(editDraft, { input: { text: "changed" } })).toMatchObject({ text: "Hi Ann" });
  expect(app.run(closeDraft)).toMatchObject({ phase: "sending" });
  expect(open("Other", "g:m2")).toMatchObject({ phase: "sending", reply: "g:m1" });
  expect(app.run(endSend, { input: { key: "stale", error: "" } })).toMatchObject({
    phase: "sending",
  });

  expect(app.run(endSend, { input: { key, error: "535" } })).toMatchObject({
    phase: "failed",
    error: "535",
  });
  expect(app.run(endSend, { input: { key, error: "" } })).toMatchObject({ phase: "failed" });
  expect(app.run(editDraft, { input: { text: "Hi Ann!" } })).toMatchObject({
    phase: "editing",
    error: "",
  });
  expect(app.run(beginSend)).toMatchObject({ phase: "sending" });
  expect(app.run(endSend, { input: { key, error: "" } })).toMatchObject({ phase: "closed" });
  expect(open("RE: Hello", "g:m2")).toMatchObject({ subject: "RE: Hello", text: "" });
  app.run(editDraft, { input: { html: "<p>kept</p>", text: "kept" } });
  const forward = app.run(startDraft, {
    input: { mode: "forward", account: "g", reply: "g:m2", to: "", cc: "", subject: "Hello" },
  });
  expect(forward).toMatchObject({ mode: "forward", subject: "Fwd: Hello", text: "kept" });
  const fresh = app.run(startDraft, {
    input: { mode: "new", account: "g", reply: "", to: "", cc: "", subject: "" },
  });
  expect(fresh).toMatchObject({ mode: "new", subject: "", text: "", quote: true });
  expect(app.resolve(draft).key).not.toBe(key);
  expect(app.run(closeDraft)).toMatchObject({ phase: "closed" });
  expect(phase()).toBe("closed");
  await app.close();
});

test("pane widths are kept; widths stay within their limits", async () => {
  const kept = new Map<string, string>([["mail.layout", "{broken"]]);
  const memory = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;

  expect(app.resolve(layout)).toEqual({ rail: 168, list: 400 });
  expect(app.run(saveLayout, { input: { rail: 999, list: 10.4 } })).toEqual({
    rail: 360,
    list: 260,
  });
  expect(app.run(saveLayout, { input: { rail: 250.6, list: 512 } })).toEqual({
    rail: 251,
    list: 512,
  });
  await app.close();

  const again = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(again.resolve(layout)).toEqual({ rail: 251, list: 512 });
  await again.close();
});

test("leaving goes through the window it was given: away in a new tab, or here", async () => {
  const went: string[] = [];
  const fake = {
    open: (url: string, target: string) => void went.push(`open ${url} ${target}`),
    location: { assign: (url: string) => void went.push(`here ${url}`) },
  } as unknown as Window;
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ window: fake })],
  }).ready;
  expect(app.run(leave, { input: { url: "/api/att/x/1", away: true } })).toBe("left");
  expect(app.run(leave, { input: { url: "/oauth/start/google", away: false } })).toBe("left");
  expect(went).toEqual(["open /api/att/x/1 _blank", "here /oauth/start/google"]);
  await app.close();

  const bare = await createScope({ capsules: [exits({ file: process.env.TINKER_EXITS }), ui()] })
    .ready;
  expect(bare.run(leave, { input: { url: "/x", away: true } })).toBe("nowhere");
  await bare.close();
});

test("accounts keep the order they were dragged into; a broken memory is ignored", async () => {
  const kept = new Map<string, string>([["mail.order", "{nope"]]);
  const memory = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;

  expect(app.resolve(accountOrder)).toEqual([]);
  expect(app.run(moveAccount, { input: { order: ["b", "a"] } })).toEqual(["b", "a"]);
  expect(kept.get("mail.order")).toBe("{nope");
  expect(app.run(saveOrder)).toEqual(["b", "a"]);
  expect(kept.get("mail.order")).toBe('["b","a"]');
  await app.close();

  const fresh = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(fresh.resolve(accountOrder)).toEqual(["b", "a"]);
  await fresh.close();
});

test("the mail list grouping is remembered; a broken memory falls back to days", async () => {
  const kept = new Map<string, string>([["mail.group", "fortnight"]]);
  const memory = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;

  expect(app.resolve(grouping)).toEqual(["day"]);
  expect(app.run(setGrouping, { input: { by: ["sender", "week", "month", "sender"] } })).toEqual([
    "sender",
    "week",
  ]);
  expect(kept.get("mail.group")).toBe('["sender","week"]');
  await app.close();

  const fresh = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(fresh.resolve(grouping)).toEqual(["sender", "week"]);
  await fresh.close();

  kept.set("mail.group", "month");
  const old = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(old.resolve(grouping)).toEqual(["month"]);
  await old.close();

  kept.set("mail.group", '["day","week"]');
  const bad = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(bad.resolve(grouping)).toEqual(["day"]);
  await bad.close();
});

test("picking a grouping adds it in order; a second date level replaces the first", async () => {
  const app = await createScope({ capsules: [exits({ file: process.env.TINKER_EXITS }), ui()] })
    .ready;
  const { regroup, arrange } = app.resolve(groups).get();
  expect(regroup(["day"], "sender")).toEqual(["day", "sender"]);
  expect(regroup(["day", "sender"], "week")).toEqual(["week", "sender"]);
  expect(regroup(["day", "sender"], "day")).toEqual(["sender"]);
  expect(regroup(["sender"], "month")).toEqual(["sender", "month"]);
  expect(regroup(["day", "sender"], "off")).toEqual([]);

  const rows = [
    { at: "today", from: "a" },
    { at: "today", from: "b" },
    { at: "today", from: "a" },
    { at: "older", from: "b" },
  ];
  const items = arrange(rows, [
    (r) => ({ key: r.at, label: r.at }),
    (r) => ({ key: r.from, label: r.from.toUpperCase() }),
  ]);
  expect(
    items.map((i) => (i.kind === "head" ? `${i.depth}:${i.label}` : `${i.row.at}/${i.row.from}`)),
  ).toEqual([
    "0:today",
    "1:A",
    "today/a",
    "today/a",
    "1:B",
    "today/b",
    "0:older",
    "1:B",
    "older/b",
  ]);
  expect(arrange(rows, [() => ({ key: "", label: "" })])).toHaveLength(4);
  await app.close();
});

test("trying a look previews it until it is let go", async () => {
  const app = await createScope({ capsules: [exits({ file: process.env.TINKER_EXITS }), ui()] })
    .ready;

  expect(app.run(tryLook, { input: { font: "inter" } })).toEqual({
    theme: "",
    font: "inter",
    group: "",
    stack: "",
  });
  expect(app.resolve(look).font).toBe("inter");
  app.run(tryLook, { input: {} });
  expect(app.resolve(look)).toEqual({ theme: "", font: "", group: "", stack: "" });
  await app.close();
});

test("conversations stack by default; the choice is remembered", async () => {
  const kept = new Map<string, string>();
  const memory = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;

  expect(app.resolve(stacked)).toBe(true);
  expect(app.run(setStacked, { input: { on: false } })).toBe(false);
  expect(kept.get("mail.stack")).toBe("off");
  await app.close();

  const fresh = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(fresh.resolve(stacked)).toBe(false);
  await fresh.close();
});
