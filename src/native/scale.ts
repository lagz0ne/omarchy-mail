import { data, operation } from "@tinkered/core";
import { z } from "zod/mini";

import { ask, host } from "./host";

export const scale = data({ label: "native.scale", initial: 2 });

const monitors = z.array(z.object({ focused: z.boolean(), scale: z.number() }));

export const readScale = operation({
  label: "native.readScale",
  input: z.object({ fixed: z.number() }),
  depends: { scale: scale.atScope.controller, host, ask },
  run: async ({ scale, host, ask }, { input }) => {
    const text = input.fixed || !host.monitors ? "" : (await ask(host.monitors)).out;
    const list = monitors.safeParse(text.startsWith("[") ? JSON.parse(text) : []).data ?? [];
    scale.set(input.fixed || (list.find((m) => m.focused)?.scale ?? 2));
    return scale.get();
  },
});
