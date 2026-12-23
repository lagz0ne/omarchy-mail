import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { finds, host } from "./host";

export const spawn = tag<(cmd: readonly string[], text?: Uint8Array) => void>({
  label: "desktop.spawn",
  default: (cmd, text) => {
    Bun.spawn([...cmd], {
      stdin: text === undefined ? "ignore" : new Blob([Uint8Array.from(text)]),
      stdout: "ignore",
      stderr: "ignore",
      windowsHide: true,
    }).unref();
  },
});

export const copyText = operation({
  label: "desktop.copy",
  input: z.object({ text: z.string() }),
  depends: { spawn, finds, host },
  run: ({ spawn, finds, host }, { input }) => {
    const command = host.copy.find(([bin = ""]) => finds(bin));
    if (!command) return "missing" as const;

    const mark = host.copyAs === "utf16le" ? "\uFEFF" : "";
    spawn(command, Buffer.from(mark + input.text, host.copyAs));
    return "copied" as const;
  },
});

export const openUrl = operation({
  label: "desktop.open",
  input: z.object({ url: z.url({ protocol: /^https?$/ }) }),
  depends: { spawn, host },
  run: ({ spawn, host }, { input }) => {
    spawn([...host.open, input.url]);
    return "opened" as const;
  },
});

export const warnUser = operation({
  label: "desktop.warn",
  input: z.object({ title: z.string(), text: z.string() }),
  depends: { spawn, finds, host },
  run: ({ spawn, finds, host }, { input }) => {
    if (!host.warn?.[0] || !finds(host.warn[0])) return "silent" as const;

    spawn([...host.warn, input.title, input.text]);
    return "told" as const;
  },
});
