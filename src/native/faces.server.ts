import { data, operation, resource, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { hexOf } from "./look";

export const get = tag<(url: string) => Promise<Response>>({
  label: "faces.get",
  default: (url) => fetch(url),
});

const faces = data({
  label: "faces.kept",
  mode: "keyed",
  key: (f: { readonly url: string; readonly src: string }) => ({ url: f.url }),
});

const loadFace = operation({
  label: "faces.load",
  input: z.object({ url: z.string() }),
  depends: { get, faces: faces.atScope.controller, hexOf },
  run: async ({ get, faces, hexOf }, { input }) => {
    const { url } = input;
    const res = await get(url).catch(() => null);
    if (!res?.ok) {
      faces.set({ url, src: "" });
      return "missing" as const;
    }

    const drawn = res.headers.get("content-type")?.includes("svg");
    if (!drawn) await res.body?.cancel();
    const svg = drawn
      ? (await res.text()).replaceAll(
          /oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g,
          (_, l: string, c: string, h: string) =>
            hexOf.run({ input: { l: Number(l), c: Number(c), h: Number(h) } }),
        )
      : "";
    const src = svg ? `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` : url;
    faces.set({ url, src });
    return "loaded" as const;
  },
});

const url = tag<string>({ label: "faces.url" });

export const face = resource({
  label: "faces.face",
  config: { url: url.required },
  depends: (c) => ({ kept: faces.of({ url: c.url }), loadFace }),
  factory: ({ kept, loadFace }, { config }) => {
    const known = kept.get();
    if (!known) void loadFace.run({ input: { url: config.url } });
    return known?.src ?? "";
  },
});
