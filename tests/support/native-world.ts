import { exits } from "@tinkered/cli/test";
import { createScope, type Tag } from "@tinkered/core";
import { memory } from "@tinkered/core/testing";

import { mail } from "@/mail";
import { spawn } from "@/native/desktop";
import { get } from "@/native/faces.server";
import { finds, platform } from "@/native/host";
import { press } from "@/native/keys";
import { pages } from "@/native/pages";
import { goTo, order, place, places } from "@/native/place";
import { spinner } from "@/native/sync";
import { cache } from "@/native/typefaces.server";
import { fonts, makeWindow } from "@/native/window";
import { theme } from "@/theme";
import { ui } from "@/ui";

import { boot, until } from "./mail-world";

const closers: Array<() => Promise<unknown>> = [];

export const closeAll = async () => {
  for (const close of closers.splice(0).reverse()) await close();
};

type Bindings = readonly Tag.Binding<unknown>[];

export async function open(images = 0, more: Bindings = []) {
  const w = await boot();
  closers.push(w.close);
  await w.signIn("google");

  const ran: string[][] = [];
  const drew: string[] = [];
  const fontBytes: number[] = [];
  const boxes = new Map<number, { x?: number; y: number; width?: number; height: number }>();
  const scrolled = { at: 0 };
  const app = await createScope({
    tags: [
      ...more,
      platform("linux"),
      finds(() => true),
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
          getElementBounds: (id) => boxes.get(id) ?? null,
          getListScrollTop: () => [scrolled.at],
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
          close: async () => undefined,
          tab: async () => ({
            drop: () => undefined,
            show: async (html) => void drew.push(html),
            loaded: async () => undefined,
            resize: async () => undefined,
            measure: async () => ({ images, width: 700, height: 1_700, links: [], codes: [] }),
            shoot: async (y) => `tile-${y}`,
          }),
        }),
      }),
      places(),
      spinner(),
    ],
  }).ready;
  closers.push(() => app.close());

  const key = (char: string, more: { ctrl?: boolean; key?: string } = {}) =>
    app.run(press, { input: { key: char, char, ctrl: false, alt: false, ...more } });
  const at = () => app.resolve(place);
  await app.run(goTo, { input: { path: "/box/all" } });
  await until(() => app.resolve(order).length === 2);
  return {
    ...w,
    app,
    key,
    at,
    ran,
    drew,
    fontBytes,
    boxes,
    scrolled,
    first: app.resolve(order)[0] ?? "",
  };
}
