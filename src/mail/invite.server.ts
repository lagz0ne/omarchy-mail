import { operation, tag } from "@tinkered/core";
import ICAL from "ical.js";
import { z } from "zod/mini";

import { type Invite, answer } from "./contract";
import { readMime } from "./render.server";

const methods = z.catch(
  z.pipe(
    z.pipe(
      z.string(),
      z.transform((m) => m.toLowerCase()),
    ),
    z.enum(["request", "cancel", "reply"]),
  ),
  "request",
);

const text = z.catch(z.string(), "");

const answers = tag<Readonly<Record<string, z.infer<typeof answer>>>>({
  label: "invite.answers",
  default: { ACCEPTED: "yes", DECLINED: "no", TENTATIVE: "maybe" },
});

const days = tag<Readonly<Record<string, string>>>({
  label: "invite.days",
  default: { MO: "Mon", TU: "Tue", WE: "Wed", TH: "Thu", FR: "Fri", SA: "Sat", SU: "Sun" },
});

const units = tag<Readonly<Record<string, string>>>({
  label: "invite.units",
  default: { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" },
});

const callAt = tag<RegExp>({
  label: "invite.callAt",
  default:
    /https:\/\/(?:meet\.google\.com\/[\w-]+|teams\.microsoft\.com\/l\/meetup-join\/[^\s"<>]+|[\w.-]*zoom\.us\/j\/[^\s"<>]+)/,
});

const recurShape = z.object({
  freq: z.catch(z.string(), ""),
  interval: z.catch(z.number(), 1),
  parts: z.catch(z.object({ BYDAY: z.catch(z.array(z.string()), []) }), { BYDAY: [] }),
});

const repeatOf = operation({
  label: "invite.repeat",
  input: z.unknown(),
  depends: { days, units },
  run: ({ days, units }, { input }) => {
    if (!input) return "";
    const rule = recurShape.parse(input);
    const unit = units[rule.freq];
    if (!unit) return "Repeats";

    const every = rule.interval > 1 ? `Every ${rule.interval} ${unit}s` : `Every ${unit}`;
    const on = rule.parts.BYDAY.map((d) => days[d.slice(-2)] ?? d).join(", ");
    return on ? `${every} on ${on}` : every;
  },
});

const personOf = operation({
  label: "invite.person",
  input: z.unknown(),
  run: (_, { input }) => {
    if (!(input instanceof ICAL.Property)) return { name: "", address: "" };
    const address = text.parse(input.getFirstValue()).replace(/^mailto:/i, "");
    return { name: text.parse(input.getParameter("cn")), address: address.toLowerCase() };
  },
});

const icsRoot = operation({
  label: "invite.root",
  input: z.string(),
  run: (_, { input }) => {
    try {
      const root = new ICAL.Component(z.custom<unknown[]>(Array.isArray).parse(ICAL.parse(input)));
      for (const zone of root.getAllSubcomponents("vtimezone")) {
        ICAL.TimezoneService.register(new ICAL.Timezone(zone));
      }
      return root;
    } catch {
      return null;
    }
  },
});

const callOf = operation({
  label: "invite.call",
  input: z.object({ conference: z.string(), where: z.string(), about: z.string() }),
  depends: { callAt },
  run: ({ callAt }, { input }) =>
    input.conference || (`${input.where}\n${input.about}`.match(callAt)?.[0] ?? ""),
});

const peopleOf = operation({
  label: "invite.people",
  input: z.object({ vevent: z.instanceof(ICAL.Component), own: z.array(z.string()) }),
  depends: { personOf, answers },
  run: ({ personOf, answers }, { input }) => {
    const own = input.own.map((a) => a.toLowerCase());
    const attendees = input.vevent.getAllProperties("attendee").map((p) => {
      const said = text.parse(p.getParameter("partstat")).toUpperCase();
      return { ...personOf.run({ input: p }), answer: answers[said] ?? ("waiting" as const) };
    });
    const mine = attendees.find((p) => own.includes(p.address))?.answer;
    return { attendees, mine: mine ?? ("" as const) };
  },
});

export const parseInvite = operation({
  label: "invite.parse",
  input: z.object({ ics: z.string(), own: z.array(z.string()) }),
  depends: { icsRoot, repeatOf, personOf, peopleOf, callOf },
  run: (deps, { input }): Invite | null => {
    const root = deps.icsRoot.run({ input: input.ics });
    const vevent = root?.getFirstSubcomponent("vevent");
    if (!root || !vevent) return null;

    const event = new ICAL.Event(vevent);
    const start = event.startDate;
    if (!start) return null;

    const where = text.parse(vevent.getFirstPropertyValue("location"));
    const about = text.parse(vevent.getFirstPropertyValue("description"));
    const conference = text.parse(vevent.getFirstPropertyValue("x-google-conference"));
    return {
      method: methods.parse(root.getFirstPropertyValue("method")),
      uid: text.parse(event.uid),
      title: text.parse(event.summary),
      start: start.toJSDate().getTime(),
      end: (event.endDate ?? start).toJSDate().getTime(),
      allDay: start.isDate,
      zone: text.parse(start.zone?.tzid).replace(/^floating$/, ""),
      repeats: deps.repeatOf.run({ input: vevent.getFirstPropertyValue("rrule") }),
      location: where,
      call: deps.callOf.run({ input: { conference, where, about } }),
      organizer: deps.personOf.run({ input: vevent.getFirstProperty("organizer") }),
      ...deps.peopleOf.run({ input: { vevent, own: input.own } }),
    };
  },
});

export const inviteOf = operation({
  label: "invite.of",
  input: z.object({ mime: z.instanceof(Uint8Array), own: z.array(z.string()) }),
  depends: { readMime, parseInvite },
  run: async ({ readMime, parseInvite }, { input }) => {
    const mail = await readMime.run({ input: { mime: input.mime } });
    const part = mail.attachments.find((a) => /^text\/calendar|application\/ics/i.test(a.mimeType));
    if (!part) return null;

    const ics =
      typeof part.content === "string" ? part.content : new TextDecoder().decode(part.content);
    return parseInvite.run({ input: { ics, own: input.own } });
  },
});
