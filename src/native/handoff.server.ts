import { ws } from "@tinkered/bun/client";
import { createScope } from "@tinkered/core";

import { mail } from "@/mail";

import { handOver, wakeServer } from "./backend.server";
import { warnUser } from "./desktop";
import { origin, shared } from "./origin";

const early = createScope();

if (!process.env.MAIL_URL) await early.run(wakeServer, { input: { origin, shared } });

const live = await createScope({
  capsules: [
    ws.client({ url: `${origin.replace(/^http/, "ws")}/rpc` }),
    mail.api({ remote: ws.client }),
  ],
}).ready;

const done = await live.run(handOver, { input: { link: process.argv[2] ?? "" } });

if (done === "lost") {
  early.run(warnUser, {
    input: { title: "Mail could not open that link", text: "Is Mail running?" },
  });
}

process.exit(done === "handed" ? 0 : 1);
