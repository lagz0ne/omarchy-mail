import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, test } from "vite-plus/test";

import { peek } from "@/mail/peek";
import { families, looks } from "@/native/look";
import { drawPeek, enterRow, leaveRow, peekPage } from "@/native/peek";
import { openMail } from "@/native/place";
import { seats } from "@/native/rows";
import { cache, chosenTypeface, loadTypeface, reach, typeface } from "@/native/typefaces.server";
import { openWindow } from "@/native/window";

import { until } from "./support/mail-world";
import { closeAll, open } from "./support/native-world";

afterEach(closeAll);

test("resting on a row shows its peek and draws it, leaving hides it", async () => {
  const w = await open();
  const input = { id: w.first, on: false };
  expect(await w.app.run(enterRow, { input: { ...input, on: true } })).toBe("still");
  expect(await w.app.run(enterRow, { input })).toBe("moved");
  await w.app.run(leaveRow, { input });

  w.app.run(openWindow);
  w.app.resolve(seats).pane = { id: 1 };
  w.app.resolve(seats).rows.set(w.first, { id: 2 });
  w.boxes.set(1, { x: 180, y: 70, width: 400, height: 640 }).set(2, { y: 600, height: 56 });
  expect(await w.app.run(enterRow, { input })).toBe("shown");
  expect(w.app.resolve(peek)).toMatchObject({ id: w.first, left: 590, top: 338 });
  expect(w.app.resolve(peekPage({})).get()?.width).toBe(700);
  expect(await w.app.run(drawPeek, { input })).toBe("kept");

  expect(await w.app.run(leaveRow, { input: { id: "other" } })).toBe("moved");
  expect(await w.app.run(leaveRow, { input })).toBe("hid");
  expect(await w.app.run(drawPeek, { input })).toBe("words");
});

test("opening a mail puts its peek away", async () => {
  const w = await open();
  const waiting = w.app.run(enterRow, { input: { id: w.first, on: false } });
  await w.app.run(openMail, { input: { id: w.first } });
  expect(await waiting).toBe("moved");
  expect(w.app.resolve(peek).id).toBe("");
});

test("a typeface is fetched once, registered and known by its own name", async () => {
  const asked: string[] = [];
  const ttf = await Bun.file("src/native/fonts/Geist-Regular.ttf").bytes();
  const w = await open(0, [
    cache(mkdtempSync(join(tmpdir(), "faces-"))),
    reach(async (url) => {
      asked.push(url);
      if (url.includes("Lost")) return new Response("", { status: 400 });
      return url.includes("/css")
        ? new Response("src: url(https://f.example/a.ttf)")
        : new Response(ttf);
    }),
  ]);
  const input = { name: "inter", family: "Inter" };
  expect(await w.app.run(loadTypeface, { input })).toBe("bundled");

  w.app.run(openWindow);
  expect(await w.app.run(loadTypeface, { input })).toBe("ready");
  expect(await w.app.run(loadTypeface, { input })).toBe("kept");
  expect(asked).toHaveLength(2);
  expect(asked[0]).toContain("vietnamese");
  expect(w.app.resolve(families)).toEqual({ Inter: "Geist" });
  expect(w.fontBytes.at(-1)).toBe(ttf.length);

  const lost = { name: "lost", family: "Lost" };
  expect(await w.app.run(loadTypeface, { input: lost })).toBe("missing");
  expect(w.app.resolve(typeface({ name: "geist" })).get()).toBe("ready");
  expect(w.app.resolve(typeface({ name: "nowhere" })).get()).toBe("asked");
  expect(w.app.resolve(looks({})).get().font).not.toBe("");

  const chosen = w.app.resolve(chosenTypeface({}));
  chosen.watch(() => undefined);
  await until(() => typeof chosen.get() === "string");
});
