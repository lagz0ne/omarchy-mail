import { operation, tag } from "@tinkered/core";
import { z } from "zod";

export const spawn = tag<(cmd: readonly string[], text?: string) => void>({
  label: "desktop.spawn",
  default: (cmd, text) => {
    Bun.spawn([...cmd], {
      stdin: text === undefined ? "ignore" : new Blob([text]),
      stdout: "ignore",
      stderr: "ignore",
    }).unref();
  },
});

export const copyText = operation({
  label: "desktop.copy",
  input: z.object({ text: z.string() }),
  depends: { spawn },
  run: ({ spawn }, { input }) => {
    spawn(["wl-copy"], input.text);
    return "copied" as const;
  },
});

export const openUrl = operation({
  label: "desktop.open",
  input: z.object({ url: z.url({ protocol: /^https?$/ }) }),
  depends: { spawn },
  run: ({ spawn }, { input }) => {
    spawn(["xdg-open", input.url]);
    return "opened" as const;
  },
});
