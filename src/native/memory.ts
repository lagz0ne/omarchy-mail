import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { resource, tag } from "@tinkered/core";
import { z } from "zod";

const stateFile = tag<string>({
  label: "memory.file",
  default: join(
    process.env.MAIL_NATIVE_STATE ??
      join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local/state"), "omarchy-mail"),
    "native.json",
  ),
});

const saved = z.record(z.string(), z.string());

export const memory = resource({
  label: "native.memory",
  depends: { stateFile },
  factory: ({ stateFile }) => {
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
