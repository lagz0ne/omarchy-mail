import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { makeTestClock } from "@tinkered/core/testing";
import { expect, test } from "vite-plus/test";

import { armBriefly } from "@/native/place";
import { follow, landOn, lines, seats, seer, sideOf } from "@/native/rows";
import { words } from "@/native/words";
import { armed, ui } from "@/ui";

const open = () => createScope({ capsules: [exits({ file: process.env.TINKER_EXITS })] }).ready;

const pane = { y: 100, height: 740 };

test("a row is above, below or on the pane", async () => {
  const app = await open();
  const side = (y: number) => app.run(sideOf, { input: { row: { y, height: 74 }, pane } });

  expect([side(300), side(60), side(800)]).toEqual(["seen", "above", "below"]);
  expect(app.run(sideOf, { input: { row: null, pane } })).toBe("unseen");
  await app.close();
});

test("a row past an edge lands just inside that edge", async () => {
  const app = await open();
  const at = { height: 740, top: 5 };

  expect(app.run(landOn, { input: { ...at, at: 4, side: "above" } })).toBe(3);
  expect(app.run(landOn, { input: { ...at, at: 20, side: "below" } })).toBe(12);
  expect(app.run(landOn, { input: { ...at, at: 0, side: "unseen" } })).toBe(0);
  await app.close();
});

test("follow scrolls only to a row the list holds and does not show", async () => {
  const app = await open();
  const went: number[] = [];
  const bounds: Record<number, typeof pane> = { 1: pane, 7: { y: 300, height: 74 } };
  expect(app.run(follow, { input: { id: "a" } })).toBe("absent");

  app.controller(seer).set({
    getElementBounds: (id) => bounds[id] ?? null,
    getListScrollTop: () => [0],
    scrollToItem: (_, at) => void went.push(at),
  });
  app.controller(lines).set(["", "a", ...Array.from({ length: 30 }, (_, i) => `m${i}`)]);
  const seat = app.resolve(seats);
  seat.pane = { id: 1 };
  seat.list = { id: 2 };
  seat.rows.set("a", { id: 7 });

  expect(app.run(follow, { input: { id: "a" } })).toBe("seen");
  expect(app.run(follow, { input: { id: "m25" } })).toBe("moved");
  expect(app.run(follow, { input: { id: "nobody" } })).toBe("absent");
  expect(went).toEqual([19]);
  await app.close();
});

test("a group's trash question ends by itself, and leaves a newer one alone", async () => {
  const clock = makeTestClock();
  const app = await createScope({
    clock,
    capsules: [exits({ file: process.env.TINKER_EXITS }), ui()],
  }).ready;

  const first = app.run(armBriefly, { input: { key: "a" } });
  clock.advance(3_000);
  const second = app.run(armBriefly, { input: { key: "b" } });
  clock.advance(1_000);
  expect(await first).toBe("moved");
  expect(app.resolve(armed)).toBe("b");

  clock.advance(3_000);
  expect(await second).toBe("expired");
  expect(app.resolve(armed)).toBe("");
  await app.close();
});

test("sizes and unread counts read as short words", async () => {
  const app = await open();
  const say = app.resolve(words({})).get();

  expect(say.count(120)).toBe("99+");
  expect(say.size(10)).toBe("1 KB");
  expect(say.size(3 << 20)).toBe("3.0 MB");
  await app.close();
});
