import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { memory } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import { hopes } from "@/mail/hope";
import { copyText, openUrl, spawn } from "@/native/desktop";
import { postDraft, writeDraft } from "@/native/draft";
import { face, get } from "@/native/faces.server";
import { press } from "@/native/keys";
import { looks } from "@/native/look";
import { drawn, pages, room, shownPage } from "@/native/pages";
import { movePick, pickItem, picks, typeQuery } from "@/native/picks";
import {
  actOnGroup,
  answerMail,
  flipTrust,
  goTo,
  openMail,
  order,
  place,
  places,
  shown,
} from "@/native/place";
import { heading, rows, seer } from "@/native/rows";
import { readScale, scale } from "@/native/scale";
import { fonts, makeWindow, openWindow } from "@/native/window";
import { theme } from "@/theme";
import { draft, editDraft, paletteOpen, railOpen, ui, wide } from "@/ui";

import { boot, until } from "./support/mail-world";

const closers: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

async function open(images = 0) {
  const w = await boot();
  closers.push(w.close);
  await w.signIn("google");

  const ran: string[][] = [];
  const drew: string[] = [];
  const fontBytes: number[] = [];
  const app = await createScope({
    tags: [
      spawn((cmd) => void ran.push([...cmd])),
      get(async (url) =>
        url.includes("none")
          ? new Response("", { status: 404 })
          : new Response('<svg fill="oklch(0.7 0.1 200)"/>', {
              headers: { "content-type": "image/svg+xml" },
            }),
      ),
      fonts(["package.json"]),
      makeWindow(() => ({
        renderer: null,
        font: (bytes) => void fontBytes.push(bytes.length),
        see: {
          getElementBounds: () => null,
          getListScrollTop: () => [0],
          scrollToItem: () => undefined,
        },
      })),
    ],
    capsules: [
      exits({ file: process.env.TINKER_EXITS }),
      memory.client({ peer: w.server }),
      mail.board({ read: memory.client }),
      mail.api({ remote: memory.client }),
      theme.board({ read: memory.client }),
      theme.api({ remote: memory.client }),
      ui(),
      pages({
        openDrawer: async () => ({
          onGone: () => undefined,
          close: async () => undefined,
          tab: async () => ({
            show: async (html) => void drew.push(html),
            loaded: async () => undefined,
            resize: async () => undefined,
            measure: async () => ({ images, width: 700, height: 1_700, links: [], codes: [] }),
            shoot: async (y) => `tile-${y}`,
          }),
        }),
      }),
      places(),
    ],
  }).ready;
  closers.push(() => app.close());

  const key = (char: string, more: { ctrl?: boolean; key?: string } = {}) =>
    app.run(press, { input: { key: char, char, ctrl: false, alt: false, ...more } });
  const at = () => app.resolve(place);
  await app.run(goTo, { input: { path: "/box/all" } });
  await until(() => app.resolve(order).length === 2);
  return { ...w, app, key, at, ran, drew, fontBytes, first: app.resolve(order)[0] ?? "" };
}

test("j and k walk the list, G and gg reach its ends", async () => {
  const w = await open();
  const [one = "", two = ""] = w.app.resolve(order);

  expect(await w.key("j")).toBe("done");
  expect(w.at().id).toBe(one);
  await w.key("j");
  expect(w.at().id).toBe(two);
  await w.key("k");
  expect(w.at().id).toBe(one);

  await w.key("G");
  expect(w.at().id).toBe(two);
  await w.key("g");
  await w.key("g");
  expect(w.at().id).toBe(one);
  expect(await w.key("z")).toBe("none");
});

test("the opened mail is drawn in tiles, and so is its neighbour", async () => {
  const w = await open(1);
  w.app.controller(scale).set(2);
  w.app.controller(room).set(700);
  await w.app.run(openMail, { input: { id: w.first } });
  await until(() => Object.keys(w.app.resolve(drawn)).length === 2);

  const { page, fault } = w.app.resolve(shownPage({})).get();
  expect(fault).toBe("");
  expect(page?.tiles.map((t) => [t.y, t.h])).toEqual([
    [0, 800],
    [800, 800],
    [1_600, 100],
  ]);

  const before = w.drew.length;
  await w.key("j");
  await until(() => w.app.resolve(shown).state === "ready");
  expect(w.app.resolve(shownPage({})).get().page?.height).toBe(1_700);
  expect(w.drew.length).toBe(before);
});

test("keys act on the open mail", async () => {
  const w = await open();
  await w.app.run(openMail, { input: { id: w.first } });
  expect(w.app.resolve(shown).state).toBe("ready");

  await w.key("s");
  await w.key("i");
  expect(w.at().images).toBe(true);
  await w.app.run(flipTrust);
  await w.key("]");

  await w.key("f");
  expect(w.app.resolve(wide)).toBe(true);
  await w.key("escape", { key: "escape" });
  expect(w.app.resolve(wide)).toBe(false);
  await w.key("escape", { key: "escape" });
  expect(w.at().id).toBe("");

  await w.app.run(openMail, { input: { id: w.first } });
  await w.key("u");
  expect(w.at().id).toBe("");
  await w.app.run(openMail, { input: { id: w.first } });
  await w.key("e");
  await until(() => !w.app.resolve(order).includes(w.first));
});

test("a group acts as one, and closes the open mail with it", async () => {
  const w = await open();
  await w.app.run(openMail, { input: { id: w.first } });
  const ids = [...w.app.resolve(order)];
  await w.app.run(actOnGroup, { input: { ids, box: "all", action: "archive" } });

  expect(w.at().id).toBe("");
  await until(() => w.app.resolve(order).length === 0);
  expect(w.app.resolve(hopes).notice.text).toBe("");
});

test("a reply is written as text and html, then sent", async () => {
  const w = await open();
  expect(w.app.run(answerMail, { input: { mode: "reply" } })).toBe("nothing");
  await w.app.run(openMail, { input: { id: w.first } });
  w.app.run(answerMail, { input: { mode: "all" } });
  await w.key("r");
  expect(w.app.resolve(draft).phase).toBe("editing");
  expect(await w.key("j")).toBe("typing");

  const wrote = w.app.run(writeDraft, {
    input: { text: "Hi <you>\nsee https://a.dev/x\n\nBye" },
  });
  expect(wrote).toEqual(w.app.resolve(draft));
  expect(w.app.resolve(draft).html).toBe(
    '<p>Hi &lt;you&gt;<br>see <a href="https://a.dev/x">https://a.dev/x</a></p><p>Bye</p>',
  );

  const { to } = w.app.resolve(draft);
  w.app.run(editDraft, { input: { to: " , " } });
  expect(await w.app.run(postDraft)).toBe("unready");
  w.app.run(editDraft, { input: { to } });
  await w.app.run(postDraft);
  expect(w.app.resolve(draft).phase).toBe("closed");
});

test("the palette filters, moves and goes", async () => {
  const w = await open();
  await w.key("/");
  expect(w.app.resolve(paletteOpen)).toBe(true);
  expect(await w.key("j")).toBe("palette");

  w.app.run(typeQuery, { input: { text: "s" } });
  w.app.run(movePick, { input: { by: 1 } });
  expect(w.app.resolve(picks({})).get().chosen).toBe(1);
  w.app.run(typeQuery, { input: { text: "fold the" } });
  const { items } = w.app.resolve(picks({})).get();
  expect(items.map((i) => i.id)).toEqual(["search", "rail"]);

  const was = w.app.resolve(railOpen);
  await w.app.run(pickItem, { input: { at: 1 } });
  expect(w.app.resolve(railOpen)).toBe(!was);
  expect(w.app.resolve(paletteOpen)).toBe(false);
});

test("Ctrl with a digit opens that mailbox, and a path opens a screen", async () => {
  const w = await open();
  const folders = w.app.resolve(mail.board.folders.where({}));
  const accounts = w.app.resolve(mail.board.accounts.where({}));
  folders.watch(() => undefined);
  accounts.watch(() => undefined);
  await until(() => folders.get().length > 0 && accounts.get().length > 0);

  await w.key("2", { ctrl: true });
  expect(w.at().box).not.toBe("all");
  expect(w.app.resolve(heading({ box: w.at().box })).get().above).toContain("unread");

  await w.app.run(goTo, { input: { path: "/settings/appearance/font" } });
  expect(w.at()).toMatchObject({ screen: "settings", tab: "appearance", part: "font" });
  expect(w.app.resolve(heading({ box: "search: Big  Cat" })).get().asked).toBe("big cat");
  expect(w.app.resolve(rows({ box: "search:x" })).get().items).toEqual([]);
});

test("the theme's colours, the faces and the window come up without a screen", async () => {
  const w = await open();
  const look = w.app.resolve(looks({})).get();
  expect(look.canvas).toMatch(/^oklab\(/);
  expect(look.card).toHaveLength(3);

  const seen = w.app.resolve(face({ url: "http://x/a" }));
  const missing = w.app.resolve(face({ url: "http://x/none" }));
  seen.watch(() => undefined);
  missing.watch(() => undefined);
  await until(() => seen.get() !== "");
  expect(atob(seen.get().split(",")[1] ?? "")).toMatch(/fill="#[0-9a-f]{6}"/);
  expect(missing.get()).toBe("");

  expect(w.app.run(openWindow)).toBe(null);
  expect(w.fontBytes).toHaveLength(1);
  expect(w.app.resolve(seer)).not.toBe(null);
  expect(await w.app.run(readScale, { input: { fixed: 1.5 } })).toBe(1.5);

  w.app.run(copyText, { input: { text: "x" } });
  w.app.run(openUrl, { input: { url: "https://a.dev/" } });
  expect(w.ran).toEqual([["wl-copy"], ["xdg-open", "https://a.dev/"]]);
});
