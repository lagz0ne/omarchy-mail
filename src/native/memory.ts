import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { resource } from "@tinkered/core";
import { z } from "zod/mini";

import { around, host } from "./host";

const saved = z.record(z.string(), z.string());

export const memory = resource({
  label: "native.memory",
  depends: { host, around },
  factory: ({ host, around }) => {
    const stateFile = join(around.env.MAIL_NATIVE_STATE || host.state, "native.json");
    const kept: Record<string, string> = {};
    try {
      Object.assign(kept, saved.parse(JSON.parse(readFileSync(stateFile, "utf8"))));
    } catch {
      mkdirSync(dirname(stateFile), { recursive: true });
    }

    return {
      getItem: (key: string) => kept[key] ?? null,
      setItem: (key: string, value: string) => {
        kept[key] = value;
        writeFileSync(stateFile, JSON.stringify(kept, null, 1));
      },
    };
  },
});
