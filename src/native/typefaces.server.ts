import { join } from "node:path";

import { data, operation, resource, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { themeBoard } from "@/theme/contract";

import { host } from "./host";
import { families } from "./look";

export const reach = tag<(url: string) => Promise<Response>>({
  label: "typefaces.reach",
  default: (url) => fetch(url, { headers: { "user-agent": "Mozilla/5.0" } }),
});

const sheet = tag<string>({
  label: "typefaces.sheet",
  default: "https://fonts.googleapis.com/css",
});

const subsets = tag<string>({
  label: "typefaces.subsets",
  default: "latin,latin-ext,vietnamese,cyrillic,greek",
});

export const cache = tag<string | null>({ label: "typefaces.cache", default: null });

const bundled = tag<readonly string[]>({
  label: "typefaces.bundled",
  default: ["system", "geist"],
});

type Register = (bytes: Uint8Array) => void;

export const register = data<Register | null>({ label: "typefaces.register", initial: null });

type State = "ready" | "missing";

const asked = resource({ label: "typefaces.asked", factory: () => new Set<string>() });

const states = data<Readonly<Record<string, State>>>({ label: "typefaces.states", initial: {} });

const file = operation({
  label: "typefaces.file",
  input: z.object({ url: z.string() }),
  depends: { reach, cache, host },
  run: async ({ reach, cache, host }, { input: { url } }) => {
    const folder = cache ?? join(host.cache, "typefaces");
    const kept = Bun.file(join(folder, `${Bun.hash(url).toString(36)}.ttf`));
    if (await kept.exists()) return kept.bytes();

    const res = await reach(url);
    if (!res.ok) throw new Error(`Font file answered ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    await Bun.write(kept, bytes);
    return bytes;
  },
});

const addresses = operation({
  label: "typefaces.addresses",
  input: z.object({ name: z.string(), family: z.string() }),
  depends: { reach, sheet, subsets, cache },
  run: async ({ reach, sheet, subsets, cache }, { input: { name, family } }) => {
    const kept = Bun.file(`${cache}/${name}.css`);
    if (await kept.exists()) return kept.text();

    const res = await reach(
      `${sheet}?${new URLSearchParams({ family: `${family}:400,600,700`, subset: subsets })}`,
    );
    if (!res.ok) throw new Error(`Font list answered ${res.status}`);
    const css = await res.text();
    await Bun.write(kept, css);
    return css;
  },
});

export const ownName = operation({
  label: "typefaces.ownName",
  input: z.object({ bytes: z.instanceof(Uint8Array) }),
  run: (_, { input: { bytes } }) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tables = Array.from({ length: view.getUint16(4) }, (_, i) => 12 + i * 16);
    const entry = tables.find((at) => view.getUint32(at) === 0x6e616d65);
    if (entry === undefined) return "";

    const table = view.getUint32(entry + 8);
    const text = table + view.getUint16(table + 4);
    const names = new Map<number, string>();
    for (let i = 0; i < view.getUint16(table + 2); i++) {
      const at = table + 6 + i * 12;
      if (view.getUint16(at) !== 3) continue;

      const from = text + view.getUint16(at + 10);
      const raw = bytes.slice(from, from + view.getUint16(at + 8));
      names.set(view.getUint16(at + 6), new TextDecoder("utf-16be").decode(raw));
    }
    return names.get(16) ?? names.get(1) ?? "";
  },
});

export const loadTypeface = operation({
  label: "typefaces.load",
  input: z.object({ name: z.string(), family: z.string() }),
  depends: {
    states: states.atScope.controller,
    register: register.atScope.controller,
    asked,
    families: families.atScope.controller,
    bundled,
    addresses,
    file,
    ownName,
  },
  run: async (
    { states, register, asked, families, bundled, addresses, file, ownName },
    { input },
  ) => {
    const add = register.get();
    if (!add || bundled.includes(input.name)) return "bundled" as const;
    if (asked.has(input.name)) return "kept" as const;

    asked.add(input.name);
    const done = await addresses
      .run({ input })
      .then(async (css) => {
        const urls = css.match(/https:\/\/[^)\s'"]+\.ttf/g) ?? [];
        const files = await Promise.all(urls.map((url) => file.run({ input: { url } })));
        for (const bytes of files) add(bytes);

        const own = files[0] ? ownName.run({ input: { bytes: files[0] } }) : "";
        if (own) families.set({ ...families.get(), [input.family]: own });
        return urls.length > 0 ? ("ready" as const) : ("missing" as const);
      })
      .catch(() => "missing" as const);

    states.set({ ...states.get(), [input.name]: done });
    return done;
  },
});

export const chosenTypeface = resource({
  label: "typefaces.chosen",
  config: {},
  depends: () => ({
    choice: themeBoard.fontChoice,
    fonts: themeBoard.fonts.where({}),
    register,
    loadTypeface,
  }),
  factory: ({ choice, fonts, register, loadTypeface }) => {
    const face = fonts.get().find((f) => f.name === choice.get());
    if (face && register) {
      void loadTypeface.run({ input: { name: face.name, family: face.family } });
    }
    return face?.family ?? "";
  },
});

const name = tag<string>({ label: "typefaces.name" });

export const typeface = resource({
  label: "typefaces.face",
  config: { name: name.required },
  depends: () => ({ fonts: themeBoard.fonts.where({}), states, register, bundled, loadTypeface }),
  factory: ({ fonts, states, register, bundled, loadTypeface }, { config }) => {
    const face = fonts.get().find((f) => f.name === config.name);
    if (face && register && !states[config.name]) {
      void loadTypeface.run({ input: { name: face.name, family: face.family } });
    }
    return states[config.name] ?? (bundled.includes(config.name) ? "ready" : "asked");
  },
});
