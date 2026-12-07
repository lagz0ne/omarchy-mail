import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import {
  accountOrder,
  editFolders,
  foldersEdited,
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

  expect(app.resolve(grouping)).toBe("day");
  expect(app.run(setGrouping, { input: { by: "week" } })).toBe("week");
  expect(kept.get("mail.group")).toBe("week");
  await app.close();

  const fresh = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui({ memory })],
  }).ready;
  expect(fresh.resolve(grouping)).toBe("week");
  await fresh.close();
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
