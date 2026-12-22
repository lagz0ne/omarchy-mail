import { resource } from "@tinkered/core";

import type { EventRow, Opened, Route } from "@/mail/contract";

type Invite = NonNullable<Opened["invite"]>;

const day = 86_400_000;

export const words = resource({
  label: "native.words",
  config: {},
  factory: () => {
    const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
    const near = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
    const far = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
    const date = new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      day: "numeric",
      month: "short",
    });

    return {
      time: (at: number) => time.format(at),
      when: (at: number) => {
        const now = new Date();
        const then = new Date(at);
        if (then.toDateString() === now.toDateString()) return time.format(then);
        return (then.getFullYear() === now.getFullYear() ? near : far).format(then);
      },
      count: (unread: number) => (unread > 99 ? "99+" : String(unread)),
      size: (bytes: number) =>
        bytes < 1_048_576
          ? `${Math.max(1, Math.round(bytes / 1024))} KB`
          : `${(bytes / 1_048_576).toFixed(1)} MB`,
      invite: ({ allDay, start, end }: Invite) => {
        const on = date.format(start);
        return allDay ? `${on} · all day` : `${on} · ${time.format(start)} – ${time.format(end)}`;
      },
      images: (n: number, domain: string, state: "trusted" | "hidden" | "shown") =>
        ({
          trusted: `Images from ${domain}`,
          hidden: `${n} ${n === 1 ? "image" : "images"} hidden`,
          shown: "Images shown",
        })[state],
      rule: (r: Route) => {
        const who = r.who || "anyone";
        if (r.kind === "code") return `Copy codes from ${who}`;
        if (r.kind === "signin") return `Open sign-in links from ${who}`;
        return r.host ? `Links to ${r.host}` : `Links from ${who}`;
      },
      day: (at: number, today: number) => {
        const close = { [today]: "Today", [today + day]: "Tomorrow" }[at];
        return close ? `${close} · ${date.format(at)}` : date.format(at);
      },
      phase: (event: EventRow, now: number) => {
        if (event.end <= now || event.answer === "no") return "faded" as const;
        return event.start <= now && !event.allDay ? ("going" as const) : ("ahead" as const);
      },
    };
  },
});
