import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { type CalendarStateRow, calendarState, type EventRow, provider } from "./contract";
import { sendJson } from "./net.server";
import { store } from "./store.server";

const span = tag<{ readonly back: number; readonly ahead: number }>({
  label: "calendar.span",
  default: { back: 7 * 86_400_000, ahead: 60 * 86_400_000 },
});

const googleApi = tag<string>({
  label: "calendar.googleApi",
  default: "https://www.googleapis.com/calendar/v3",
});

const graphApi = tag<string>({
  label: "calendar.graphApi",
  default: "https://graph.microsoft.com/v1.0",
});

const pagesAtMost = tag<number>({ label: "calendar.pagesAtMost", default: 5 });

const eventRow = z.object({
  account: z.string(),
  id: z.string(),
  calendar: z.string(),
  calendar_name: z.string(),
  color: z.string(),
  uid: z.string(),
  title: z.string(),
  start: z.number(),
  end: z.number(),
  all_day: z.number(),
  location: z.string(),
  call: z.string(),
  answer: z.enum(["yes", "no", "maybe", "waiting", ""]),
  organizer: z.string(),
  repeats: z.number(),
  mine: z.number(),
});

const pulledEvent = z.object({
  id: z.string(),
  calendar: z.string(),
  calendarName: z.string(),
  color: z.string(),
  uid: z.string(),
  title: z.string(),
  start: z.number(),
  end: z.number(),
  allDay: z.boolean(),
  location: z.string(),
  call: z.string(),
  answer: z.enum(["yes", "no", "maybe", "waiting", ""]),
  organizer: z.string(),
  repeats: z.boolean(),
  mine: z.boolean(),
});

export type PulledEvent = z.infer<typeof pulledEvent>;

export const loadEvents = operation({
  label: "calendar.events.load",
  input: z.object({ account: z.optional(z.string()) }),
  depends: { db: store },
  run: ({ db }, { input }): EventRow[] =>
    z
      .array(eventRow)
      .parse(
        db
          .query("select * from events where ($all or account = $account) order by start, id")
          .all({ $all: Number(input.account === undefined), $account: input.account ?? "" }),
      )
      .map(({ calendar_name, all_day, repeats, mine, ...e }) => ({
        ...e,
        calendarName: calendar_name,
        allDay: all_day === 1,
        repeats: repeats === 1,
        mine: mine === 1,
      })),
});

export const loadCalendarStates = operation({
  label: "calendar.states.load",
  input: z.object({ account: z.optional(z.string()) }),
  depends: { db: store },
  run: ({ db }, { input }): CalendarStateRow[] =>
    z
      .array(
        z.object({ account: z.string(), state: calendarState, error: z.string(), at: z.number() }),
      )
      .parse(
        db
          .query(
            "select * from calendar_states where ($all or account = $account) order by account",
          )
          .all({ $all: Number(input.account === undefined), $account: input.account ?? "" }),
      ),
});

export const noteCalendar = operation({
  label: "calendar.note",
  input: z.object({ account: z.string(), state: calendarState, error: z.string(), at: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query(
      `insert into calendar_states (account, state, error, at) values ($account, $state, $error, $at)
       on conflict (account) do update set state = $state, error = $error, at = $at`,
    ).run({ $account: input.account, $state: input.state, $error: input.error, $at: input.at });
    return input.state;
  },
});

export const keepEvents = operation({
  label: "calendar.keep",
  input: z.object({ account: z.string(), events: z.array(pulledEvent) }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const add = db.query(
      `insert or replace into events values ($account, $id, $calendar, $calendarName, $color,
       $uid, $title, $start, $end, $allDay, $location, $call, $answer, $organizer, $repeats, $mine)`,
    );
    db.transaction(() => {
      db.query("delete from events where account = $account").run({ $account: input.account });
      for (const e of input.events) {
        add.run({
          $account: input.account,
          $id: e.id,
          $calendar: e.calendar,
          $calendarName: e.calendarName,
          $color: e.color,
          $uid: e.uid,
          $title: e.title,
          $start: e.start,
          $end: e.end,
          $allDay: Number(e.allDay),
          $location: e.location,
          $call: e.call,
          $answer: e.answer,
          $organizer: e.organizer,
          $repeats: Number(e.repeats),
          $mine: Number(e.mine),
        });
      }
    })();
    return input.events.length;
  },
});

const googleList = z.object({
  items: z.catch(
    z.array(
      z.object({
        id: z.string(),
        summary: z.catch(z.string(), ""),
        summaryOverride: z.catch(z.optional(z.string()), undefined),
        backgroundColor: z.catch(z.string(), ""),
        selected: z.catch(z.optional(z.boolean()), undefined),
        primary: z.catch(z.optional(z.boolean()), undefined),
        hidden: z.catch(z.optional(z.boolean()), undefined),
      }),
    ),
    [],
  ),
});

const googleWhen = z.object({ dateTime: z.optional(z.string()), date: z.optional(z.string()) });

const googleEvent = z.object({
  id: z.string(),
  iCalUID: z.catch(z.string(), ""),
  status: z.catch(z.string(), ""),
  summary: z.catch(z.string(), ""),
  location: z.catch(z.string(), ""),
  hangoutLink: z.catch(z.string(), ""),
  start: googleWhen,
  end: z.catch(googleWhen, {}),
  recurringEventId: z.catch(z.optional(z.string()), undefined),
  organizer: z.catch(
    z.looseObject({ email: z.catch(z.string(), ""), self: z.catch(z.boolean(), false) }),
    {
      email: "",
      self: false,
    },
  ),
  attendees: z.catch(
    z.array(
      z.object({
        email: z.optional(z.string()),
        self: z.optional(z.boolean()),
        responseStatus: z.optional(z.string()),
      }),
    ),
    [],
  ),
});

const googleEvents = z.object({
  items: z.catch(z.array(googleEvent), []),
  nextPageToken: z.optional(z.string()),
});

const replies = tag<Readonly<Record<string, "yes" | "no" | "maybe" | "waiting">>>({
  label: "calendar.replies",
  default: {
    accepted: "yes",
    declined: "no",
    tentative: "maybe",
    tentativelyAccepted: "maybe",
    needsAction: "waiting",
    notResponded: "waiting",
  },
});

const whenOf = operation({
  label: "calendar.when",
  input: z.object({ at: z.string(), day: z.boolean() }),
  run: (_, { input }) => {
    if (!input.day) {
      const zoned = /(Z|[+-]\d\d:\d\d)$/.test(input.at);
      return new Date(zoned ? input.at : `${input.at}Z`).getTime();
    }
    const [y = 1970, m = 1, d = 1] = input.at.slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).getTime();
  },
});

const calendarShape = z.object({ id: z.string(), name: z.string(), color: z.string() });

const googleItem = operation({
  label: "calendar.google.item",
  input: z.object({ event: googleEvent, calendar: calendarShape }),
  depends: { replies, whenOf },
  run: ({ replies, whenOf }, { input }): PulledEvent => {
    const { event: e, calendar } = input;
    const day = !e.start.dateTime;
    const start = whenOf.run({ input: { at: `${e.start.dateTime ?? e.start.date}`, day } });
    const end = whenOf.run({ input: { at: `${e.end.dateTime ?? e.end.date}`, day } });
    const self = e.attendees.find((a) => a.self)?.responseStatus;

    return {
      id: `${calendar.id}/${e.id}`,
      calendar: calendar.id,
      calendarName: calendar.name,
      color: calendar.color,
      uid: e.iCalUID,
      title: e.summary,
      start,
      end: Number.isNaN(end) ? start : end,
      allDay: day,
      location: e.location,
      call: e.hangoutLink,
      answer: self === undefined ? "" : (replies[self] ?? "waiting"),
      organizer: e.organizer.email,
      repeats: e.recurringEventId !== undefined,
      mine: e.organizer.self,
    };
  },
});

const googlePage = operation({
  label: "calendar.google.page",
  input: z.object({
    access: z.string(),
    calendar: calendarShape,
    from: z.number(),
    to: z.number(),
    page: z.string(),
  }),
  depends: { sendJson, googleApi, googleItem },
  run: async ({ sendJson, googleApi, googleItem }, { input }) => {
    const url = new URL(`${googleApi}/calendars/${encodeURIComponent(input.calendar.id)}/events`);
    url.search = new URLSearchParams({
      timeMin: new Date(input.from).toISOString(),
      timeMax: new Date(input.to).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
      ...(input.page ? { pageToken: input.page } : {}),
    }).toString();

    const got = googleEvents.parse(
      await sendJson.run({ input: { url: url.href, token: input.access, shape: googleEvents } }),
    );
    const events = got.items
      .filter((e) => e.status !== "cancelled")
      .map((event) => googleItem.run({ input: { event, calendar: input.calendar } }));
    return { events, next: got.nextPageToken ?? "" };
  },
});

const googleEventsOf = operation({
  label: "calendar.google.events",
  input: z.object({
    access: z.string(),
    calendar: calendarShape,
    from: z.number(),
    to: z.number(),
  }),
  depends: { googlePage, pagesAtMost },
  run: async ({ googlePage, pagesAtMost }, { input }) => {
    const out: PulledEvent[] = [];
    let page = "";
    for (let n = 0; n < pagesAtMost; n++) {
      const got = await googlePage.run({ input: { ...input, page } });
      out.push(...got.events);
      page = got.next;
      if (!page) break;
    }
    return out;
  },
});

export const googleCalendar = operation({
  label: "calendar.google",
  input: z.object({ access: z.string(), from: z.number(), to: z.number() }),
  depends: { sendJson, googleApi, googleEventsOf },
  run: async (deps, { input }) => {
    const list = googleList.parse(
      await deps.sendJson.run({
        input: {
          url: `${deps.googleApi}/users/me/calendarList`,
          token: input.access,
          shape: googleList,
        },
      }),
    );
    const shown = list.items.filter((c) => c.primary || (c.selected && !c.hidden));
    const all: PulledEvent[] = [];
    for (const c of shown) {
      const calendar = { id: c.id, name: c.summaryOverride ?? c.summary, color: c.backgroundColor };
      all.push(...(await deps.googleEventsOf.run({ input: { ...input, calendar } })));
    }
    return all;
  },
});

const graphCalendars = z.object({
  value: z.catch(
    z.array(
      z.object({
        id: z.string(),
        name: z.catch(z.string(), ""),
        hexColor: z.catch(z.string(), ""),
      }),
    ),
    [],
  ),
});

const graphWhen = z.object({ dateTime: z.string() });

const graphEvent = z.object({
  id: z.string(),
  iCalUId: z.catch(z.string(), ""),
  subject: z.catch(z.string(), ""),
  isCancelled: z.catch(z.boolean(), false),
  isAllDay: z.catch(z.boolean(), false),
  isOrganizer: z.catch(z.boolean(), false),
  type: z.catch(z.string(), ""),
  start: graphWhen,
  end: graphWhen,
  location: z.catch(z.object({ displayName: z.catch(z.string(), "") }), { displayName: "" }),
  onlineMeeting: z.catch(z.nullable(z.object({ joinUrl: z.catch(z.string(), "") })), null),
  responseStatus: z.catch(z.object({ response: z.catch(z.string(), "") }), { response: "" }),
  organizer: z.catch(z.object({ emailAddress: z.object({ address: z.catch(z.string(), "") }) }), {
    emailAddress: { address: "" },
  }),
});

const graphEvents = z.object({
  value: z.catch(z.array(graphEvent), []),
  "@odata.nextLink": z.optional(z.string()),
});

const graphItem = operation({
  label: "calendar.graph.item",
  input: z.object({ event: graphEvent, calendar: calendarShape }),
  depends: { replies, whenOf },
  run: ({ replies, whenOf }, { input }): PulledEvent => {
    const { event: e, calendar } = input;
    const day = e.isAllDay;
    const said = e.responseStatus.response;
    const silent = e.isOrganizer || said === "none";

    return {
      id: `${calendar.id}/${e.id}`,
      calendar: calendar.id,
      calendarName: calendar.name,
      color: calendar.color,
      uid: e.iCalUId,
      title: e.subject,
      start: whenOf.run({ input: { at: e.start.dateTime, day } }),
      end: whenOf.run({ input: { at: e.end.dateTime, day } }),
      allDay: e.isAllDay,
      location: e.location.displayName,
      call: e.onlineMeeting?.joinUrl ?? "",
      answer: silent ? "" : (replies[said] ?? "waiting"),
      organizer: e.organizer.emailAddress.address,
      repeats: e.type === "occurrence" || e.type === "exception",
      mine: e.isOrganizer,
    };
  },
});

const graphHeaders = tag<Readonly<Record<string, string>>>({
  label: "calendar.graphHeaders",
  default: { prefer: 'outlook.timezone="UTC"' },
});

const graphEventsOf = operation({
  label: "calendar.graph.events",
  input: z.object({
    access: z.string(),
    calendar: calendarShape,
    from: z.number(),
    to: z.number(),
  }),
  depends: { sendJson, graphApi, pagesAtMost, graphHeaders, graphItem },
  run: async (deps, { input }) => {
    const first = new URL(`${deps.graphApi}/me/calendars/${input.calendar.id}/calendarView`);
    first.search = new URLSearchParams({
      startDateTime: new Date(input.from).toISOString(),
      endDateTime: new Date(input.to).toISOString(),
      $top: "200",
    }).toString();

    const out: PulledEvent[] = [];
    let next = first.href;
    for (let n = 0; n < deps.pagesAtMost && next; n++) {
      const got = graphEvents.parse(
        await deps.sendJson.run({
          input: { url: next, token: input.access, headers: deps.graphHeaders, shape: graphEvents },
        }),
      );
      for (const event of got.value.filter((e) => !e.isCancelled)) {
        out.push(deps.graphItem.run({ input: { event, calendar: input.calendar } }));
      }
      next = got["@odata.nextLink"] ?? "";
    }
    return out;
  },
});

export const graphCalendar = operation({
  label: "calendar.graph",
  input: z.object({ access: z.string(), from: z.number(), to: z.number() }),
  depends: { sendJson, graphApi, graphEventsOf },
  run: async ({ sendJson, graphApi, graphEventsOf }, { input }) => {
    const list = graphCalendars.parse(
      await sendJson.run({
        input: { url: `${graphApi}/me/calendars`, token: input.access, shape: graphCalendars },
      }),
    );

    const all: PulledEvent[] = [];
    for (const c of list.value) {
      const calendar = { id: c.id, name: c.name, color: c.hexColor };
      all.push(...(await graphEventsOf.run({ input: { ...input, calendar } })));
    }
    return all;
  },
});

export const calendarBy = operation({
  label: "calendar.by",
  input: z.object({ provider, access: z.string() }),
  depends: { googleCalendar, graphCalendar, span },
  run: async ({ googleCalendar, graphCalendar, span }, { input, clock }) => {
    const now = clock.currentTimeMillis();
    const call = { input: { access: input.access, from: now - span.back, to: now + span.ahead } };
    if (input.provider === "microsoft") return graphCalendar.run(call);
    return googleCalendar.run(call);
  },
});

const googleFound = z.object({
  items: z.catch(
    z.array(
      z.object({
        id: z.string(),
        attendees: z.catch(z.array(z.looseObject({ self: z.optional(z.boolean()) })), []),
      }),
    ),
    [],
  ),
});

const graphFound = z.object({ value: z.catch(z.array(z.object({ id: z.string() })), []) });

const sayings = tag<{
  readonly google: Readonly<Record<"yes" | "no" | "maybe", string>>;
  readonly graph: Readonly<Record<"yes" | "no" | "maybe", string>>;
}>({
  label: "calendar.sayings",
  default: {
    google: { yes: "accepted", no: "declined", maybe: "tentative" },
    graph: { yes: "accept", no: "decline", maybe: "tentativelyAccept" },
  },
});

const googleAnswer = operation({
  label: "calendar.google.answer",
  input: z.object({ access: z.string(), uid: z.string(), status: z.string() }),
  depends: { sendJson, googleApi },
  run: async ({ sendJson, googleApi }, { input }) => {
    const url = new URL(`${googleApi}/calendars/primary/events`);
    url.search = new URLSearchParams({ iCalUID: input.uid }).toString();
    const found = googleFound.parse(
      await sendJson.run({ input: { url: url.href, token: input.access, shape: googleFound } }),
    );
    const event = found.items[0];
    if (!event?.attendees.some((a) => a.self)) return "missing" as const;

    const id = encodeURIComponent(event.id);
    await sendJson.run({
      input: {
        url: `${googleApi}/calendars/primary/events/${id}?sendUpdates=all`,
        method: "PATCH",
        token: input.access,
        json: {
          attendees: event.attendees.map((a) =>
            a.self ? { ...a, responseStatus: input.status } : a,
          ),
        },
      },
    });
    return "answered" as const;
  },
});

const graphAnswer = operation({
  label: "calendar.graph.answer",
  input: z.object({ access: z.string(), uid: z.string(), say: z.string() }),
  depends: { sendJson, graphApi },
  run: async ({ sendJson, graphApi }, { input }) => {
    const url = new URL(`${graphApi}/me/events`);
    url.search = new URLSearchParams({
      $filter: `iCalUId eq '${input.uid.replace(/'/g, "''")}'`,
      $select: "id",
    }).toString();
    const found = graphFound.parse(
      await sendJson.run({ input: { url: url.href, token: input.access, shape: graphFound } }),
    );
    const event = found.value[0];
    if (!event) return "missing" as const;

    await sendJson.run({
      input: {
        url: `${graphApi}/me/events/${event.id}/${input.say}`,
        method: "POST",
        token: input.access,
        json: { sendResponse: true },
      },
    });
    return "answered" as const;
  },
});

export const answerBy = operation({
  label: "calendar.answerBy",
  input: z.object({
    provider,
    access: z.string(),
    uid: z.string(),
    answer: z.enum(["yes", "no", "maybe"]),
  }),
  depends: { googleAnswer, graphAnswer, sayings },
  run: async ({ googleAnswer, graphAnswer, sayings }, { input }) => {
    const { access, uid } = input;
    if (input.provider === "microsoft") {
      return graphAnswer.run({ input: { access, uid, say: sayings.graph[input.answer] } });
    }
    return googleAnswer.run({ input: { access, uid, status: sayings.google[input.answer] } });
  },
});
