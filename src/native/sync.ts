import { capsule, data, operation, tag } from "@tinkered/core";

import { mailApi, mailBoard } from "@/mail/contract";

import icons from "./icons.json";

const wheel = tag<{ readonly steps: number; readonly pause: number }>({
  label: "sync.wheel",
  default: { steps: 24, pause: 40 },
});

const still = { on: false, source: icons.Sync };

export const syncIcon = data({ label: "sync.icon", initial: still });

const spin = operation({
  label: "sync.spin",
  depends: { wheel, syncing: mailBoard.syncing, icon: syncIcon.atScope.controller },
  run: async ({ wheel, syncing, icon }, { clock, signal }) => {
    if (icon.get().on) return "turning" as const;

    let at = 0;
    do {
      const turn = `$1<g transform="rotate(${(at * 360) / wheel.steps} 12 12)">$2</g></svg>`;
      icon.set({ on: true, source: icons.Sync.replace(/^(<svg[^>]*>)(.*)<\/svg>$/s, turn) });
      await clock.sleep(wheel.pause, signal);
      at = (at + 1) % wheel.steps;
    } while (at !== 0 || syncing.get().busy);

    icon.set(still);
    return "done" as const;
  },
});

export const syncMail = operation({
  label: "sync.now",
  depends: { ask: mailApi["mail.sync"], spin },
  run: async ({ ask, spin }) => {
    const [asked] = await Promise.all([ask.run({ input: {} }), spin.run()]);
    return asked;
  },
});

export const spinner = capsule({
  label: "sync.spinner",
  config: { wheel },
  exports: { syncIcon },
  hooks: {
    async start({ next, load, run, closing }) {
      await next();
      const now = load(mailBoard.syncing, {
        role: "state",
        explain: "Whether mail is syncing, to turn the icon",
      });
      const turn = () => {
        if (!now.get().busy) return;
        void run(
          spin,
          { signal: closing },
          { role: "worker", explain: "Turns the sync icon" },
        ).catch(() => undefined);
      };
      closing.addEventListener("abort", now.watch(turn));

      turn();
    },
  },
});
