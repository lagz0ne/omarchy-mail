import { exits } from "@tinkered/cli/test";
import { createScope, operation } from "@tinkered/core";
import { memory } from "@tinkered/core/testing";
import { expect, test } from "vite-plus/test";
import { z } from "zod";

import { mail } from "@/mail";
import { goto } from "@/mail/contract";
import { follower } from "@/mail/follow";

const none = operation({ label: "test.none", input: z.object({}).passthrough(), run: () => [] });

const ask = operation({
  label: "test.ask",
  input: z.object({ to: z.string(), at: z.number() }),
  depends: { goto: goto.controller },
  run: ({ goto }, { input }) => goto.set(input),
});

test("the window goes where an agent asked, once, and not to an old ask", async () => {
  const start = location.pathname + location.search;
  const server = await createScope({
    capsules: [
      exits({ store: localStorage }),
      mail.board({
        serve: true,
        load: { accounts: none, messages: none, folders: none, trusted: none },
      }),
      memory.server({ services: [mail.board] }),
    ],
  }).ready;
  const seen: string[] = [];
  const pop = () => seen.push(location.pathname);
  window.addEventListener("popstate", pop);
  const tab = await createScope({
    capsules: [
      exits({ store: localStorage }),
      memory.client({ peer: server }),
      mail.board({ read: memory.client }),
      follower({ window }),
    ],
  }).ready;

  await server.run(ask, { input: { to: "/box/all/x%3A1", at: Date.now() } });
  await expect.poll(() => seen).toEqual(["/box/all/x%3A1"]);
  await server.run(ask, { input: { to: "/box/old", at: Date.now() - 120_000 } });
  await new Promise((r) => setTimeout(r, 50));
  expect(seen).toEqual(["/box/all/x%3A1"]);

  window.removeEventListener("popstate", pop);
  history.replaceState(null, "", start);
  await tab.close();
  await server.close();
});
