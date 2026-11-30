import { capsule, resource, tag } from "@tinkered/core";

import { mailBoard } from "./contract";

const waitAtMost = tag<number>({ label: "warm.waitAtMost", default: 600 });

const accounts = mailBoard.accounts.where({});

const folders = mailBoard.folders.where({});

const inbox = mailBoard.messages.where({ box: "all" }, { order: "-date", limit: 200 });

export const held = resource({
  label: "mail.held",
  depends: {
    accounts,
    folders,
    inbox,
    accountsState: mailBoard.status(accounts),
    foldersState: mailBoard.status(folders),
  },
  factory: (deps, { defer }) => {
    for (const part of [deps.accounts, deps.folders, deps.inbox]) {
      defer(part.watch(() => undefined));
    }
    const states = [deps.accountsState, deps.foldersState];
    const ready = new Promise<void>((done) => {
      for (const s of states) {
        defer(
          s.watch(() => {
            if (states.every((t) => ["ready", "fault"].includes(t.get()?.status ?? ""))) done();
          }),
        );
      }
      if (states.every((t) => ["ready", "fault"].includes(t.get()?.status ?? ""))) done();
    });
    return { ready };
  },
});

export const warm = capsule({
  label: "mail.warm",
  config: { waitAtMost },
  exports: { held },
  hooks: {
    async start({ config, next, load, clock }) {
      await next();
      const parts = await load(held, {
        role: "worker",
        explain: "Holds accounts, folders and all inboxes so the first paint has them",
      });
      await Promise.race([parts.ready, clock.sleep(config.waitAtMost)]);
    },
  },
});
