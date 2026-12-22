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

    const month = new Intl.DateTimeFormat(undefined, { month: "short" });
    const here = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    const known = new Set(Intl.supportedValuesOf("timeZone"));

    return {
      month: (at: number) => month.format(at),
      theirs: (at: number, zone: string) => {
        if (zone === here || !(known.has(zone) || zone === "UTC")) return "";
        const options = { hour: "2-digit", minute: "2-digit", timeZoneName: "short" } as const;
        return new Intl.DateTimeFormat(undefined, { ...options, timeZone: zone }).format(at);
      },
      guests: ({ organizer, attendees }: Invite) => {
        const by = organizer.name || organizer.address;
        const names = { yes: "going", maybe: "maybe", no: "not going", waiting: "waiting" };
        const counts = (["yes", "maybe", "no", "waiting"] as const).flatMap((a) => {
          const n = attendees.filter((p) => p.answer === a).length;
          return n > 0 ? [`${n} ${names[a]}`] : [];
        });
        return [by ? `From ${by}` : "", ...counts].filter(Boolean).join(" · ");
      },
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
        if (allDay) {
          const last = end - day;
          return `${on}${last > start ? ` – ${date.format(last)}` : ""} · all day`;
        }

        const same = new Date(start).toDateString() === new Date(end - 1).toDateString();
        const until = same ? time.format(end) : `${date.format(end)} ${time.format(end)}`;
        return `${on} · ${time.format(start)} – ${until}`;
      },
      images: (n: number, domain: string, state: "trusted" | "hidden" | "shown") =>
        ({
          trusted: `Images from ${domain}`,
          hidden: `${n} ${n === 1 ? "image" : "images"} hidden`,
          shown: "Images shown",
        })[state],
      rule: (r: Route) => {
        const who = r.who || "any sender";
        if (r.kind === "code") return `Copy codes from ${who}`;
        if (r.kind === "signin") return `Open sign-in links to ${r.host} from ${who}`;
        if (r.host) return `Links to ${r.host}${r.who ? ` from ${r.who}` : ""}`;
        return `Links in mail from ${r.who}`;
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
