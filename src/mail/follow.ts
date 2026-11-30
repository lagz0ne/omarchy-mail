import { capsule, tag } from "@tinkered/core";

import { mailBoard } from "./contract";

const host = tag<Window>({ label: "follow.window" });

const fresh = tag<number>({ label: "follow.fresh", default: 30_000 });

export const follower = capsule({
  label: "follow",
  config: { window: host.required, fresh },
  hooks: {
    async start({ config, next, load, closing, clock }) {
      await next();
      const w = config.window;
      const asked = load(mailBoard.goto, {
        role: "state",
        explain: "Where an agent asked the app to show",
      });
      let seen = 0;

      const go = () => {
        const { to, at } = asked.get();
        if (!to || at <= seen) return;
        seen = at;
        if (clock.currentTimeMillis() - at > config.fresh) return;

        w.history.pushState(null, "", to);
        w.dispatchEvent(new PopStateEvent("popstate"));
      };
      const stop = asked.watch(go);
      closing.addEventListener("abort", stop);
      go();
    },
  },
});
