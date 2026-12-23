import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import { hopeAnswer, hopes, said } from "@/mail/hope";
import { inviteOf, parseInvite } from "@/mail/invite.server";
import { queueTask, syncCalendar } from "@/mail/sync.server";
import { throttle } from "@/mail/throttle.server";

import { boot, until } from "./support/mail-world";

const closers: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

async function world() {
  const w = await boot();
  closers.push(w.close);

  const events = w.tab.resolve(mail.board.events.where({}));
  events.watch(() => undefined);
  const states = w.tab.resolve(mail.board.calendarStates.where({}));
  states.watch(() => undefined);
  const accounts = w.tab.resolve(mail.board.accounts.where({}));
  accounts.watch(() => undefined);
  const inbox = w.tab.resolve(mail.board.messages.where({ box: "all" }, { order: "-date" }));
  inbox.watch(() => undefined);

  const one = async (provider: "google" | "microsoft" | "gmail") => {
    await w.signIn(provider);
    await until(() => accounts.get().some((a) => a.provider === provider));
    return accounts.get().find((a) => a.provider === provider)?.id ?? "";
  };
  const has = (id: string) => until(() => inbox.get().some((m) => m.id === id));
  return { ...w, events, states, one, has };
}

const ics = (body: string, method = "REQUEST") =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `METHOD:${method}`,
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Ho_Chi_Minh",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0700",
    "TZOFFSETTO:+0700",
    "TZNAME:+07",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    body,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

const planning = ics(
  [
    "DTSTART;TZID=Asia/Ho_Chi_Minh:20261118T140000",
    "DTEND;TZID=Asia/Ho_Chi_Minh:20261118T150000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
    "UID:inv-1@google.com",
    "SUMMARY:Planning",
    "LOCATION:Room 4",
    "X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij",
    "ORGANIZER;CN=Org:mailto:org@x.org",
    "ATTENDEE;CN=Ann;PARTSTAT=TENTATIVE:mailto:Ann@gmail.com",
    "ATTENDEE;PARTSTAT=ACCEPTED:mailto:bo@x.org",
    "ATTENDEE;PARTSTAT=DECLINED:mailto:cy@x.org",
    "ATTENDEE:mailto:dee@x.org",
  ].join("\r\n"),
);

test("invites: a calendar part reads as a meeting in its own time, with who said what", async () => {
  const w = await world();
  const read = (text: string, own = ["ann@gmail.com"]) =>
    w.server.run(parseInvite, { input: { ics: text, own } });

  expect(read(planning)).toEqual({
    method: "request",
    uid: "inv-1@google.com",
    title: "Planning",
    start: Date.UTC(2026, 10, 18, 7),
    end: Date.UTC(2026, 10, 18, 8),
    allDay: false,
    zone: "Asia/Ho_Chi_Minh",
    repeats: "Every week on Mon, Wed",
    location: "Room 4",
    call: "https://meet.google.com/abc-defg-hij",
    organizer: { name: "Org", address: "org@x.org" },
    attendees: [
      { name: "Ann", address: "ann@gmail.com", answer: "maybe" },
      { name: "", address: "bo@x.org", answer: "yes" },
      { name: "", address: "cy@x.org", answer: "no" },
      { name: "", address: "dee@x.org", answer: "waiting" },
    ],
    mine: "maybe",
  });
  expect(read(planning, ["nobody@x.org"])?.mine).toBe("");

  const teams = ics(
    [
      "DTSTART;VALUE=DATE:20261224",
      "RRULE:FREQ=MONTHLY;INTERVAL=2",
      "DESCRIPTION:Join https://teams.microsoft.com/l/meetup-join/abc now",
    ].join("\r\n"),
    "CANCEL",
  );
  expect(read(teams)).toMatchObject({
    method: "cancel",
    uid: "",
    title: "",
    allDay: true,
    zone: "",
    repeats: "Every 2 months",
    call: "https://teams.microsoft.com/l/meetup-join/abc",
    organizer: { name: "", address: "" },
    attendees: [],
    mine: "",
  });
  expect(read(ics("DTSTART:20261224T010000Z\r\nRRULE:FREQ=SECONDLY"))?.repeats).toBe("Repeats");
  expect(read(ics("DTSTART:20261224T010000Z", "PUBLISH"))?.method).toBe("request");
  expect(read("BEGIN:VCALENDAR\r\nEND:VCALENDAR")).toBeNull();
  expect(read("not a calendar")).toBeNull();
  expect(read(ics("SUMMARY:No time"))).toBeNull();

  const mime = (part: string) =>
    new TextEncoder().encode(
      [
        "From: Org <org@x.org>",
        "To: ann@gmail.com",
        "Subject: Invitation",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="b"',
        "",
        "--b",
        "Content-Type: text/plain",
        "",
        "You are invited",
        "--b",
        part,
        "--b--",
        "",
      ].join("\r\n"),
    );
  const invited = mime(`Content-Type: text/calendar; method=REQUEST\r\n\r\n${planning}`);
  const own = ["ann@gmail.com"];
  expect((await w.server.run(inviteOf, { input: { mime: invited, own } }))?.title).toBe("Planning");
  const plain = mime("Content-Type: text/plain\r\n\r\nNo invite");
  expect(await w.server.run(inviteOf, { input: { mime: plain, own } })).toBeNull();
});

test("calendar sync: Google calendars shown in Google, one window of events, kept per account", async () => {
  const w = await world();
  const id = await w.one("google");

  expect(await w.server.run(syncCalendar, { input: { account: id } })).toBe("ok");
  await until(() => w.events.get().length === 3);
  const byTitle = Object.fromEntries(w.events.get().map((e) => [e.title, e]));
  expect(byTitle.Planning).toEqual({
    account: id,
    id: "ann@gmail.com/ev1_20261211",
    calendar: "ann@gmail.com",
    calendarName: "Ann",
    color: "#3366ff",
    uid: "inv-1@google.com",
    title: "Planning",
    start: Date.UTC(2026, 11, 11, 7),
    end: Date.UTC(2026, 11, 11, 8),
    allDay: false,
    location: "Room 4",
    call: "https://meet.google.com/abc-defg-hij",
    answer: "maybe",
    organizer: "org@x.org",
    repeats: true,
    mine: false,
  });
  expect(byTitle.Focus).toMatchObject({ answer: "", mine: true, end: byTitle.Focus?.start });
  expect(byTitle.Retro).toMatchObject({
    calendarName: "Work",
    allDay: true,
    start: new Date(2026, 11, 12).getTime(),
    end: new Date(2026, 11, 13).getTime(),
  });
  expect(w.states.get()).toMatchObject([{ account: id, state: "ok", error: "" }]);

  w.world.calendar = "denied";
  expect(await w.server.run(syncCalendar, { input: { account: id } })).toBe("needs");
  await until(() => w.states.get()[0]?.state === "needs");
  expect(w.states.get()[0]?.error).toBe("ProviderFailed 403");
  expect(w.events.get()).toHaveLength(3);

  w.world.calendar = "off";
  expect(await w.server.run(syncCalendar, { input: { account: id } })).toBe("failed");
  await until(() => w.states.get()[0]?.state === "failed");
  expect(w.states.get()[0]?.error).toContain("Calendar API is turned off");

  expect(await w.server.run(syncCalendar, { input: { account: "g-none" } })).toBe("gone");
});

test("calendar sync: Outlook through Graph in UTC; a Gmail-over-IMAP account has none", async () => {
  const w = await world();
  const id = await w.one("microsoft");

  expect(await w.server.run(syncCalendar, { input: { account: id } })).toBe("ok");
  await until(() => w.events.get().length === 2);
  const [standup, holiday] = w.events.get();
  expect(standup).toMatchObject({
    id: "c1/e1",
    title: "Standup",
    start: Date.UTC(2026, 11, 11, 2),
    end: Date.UTC(2026, 11, 11, 2, 15),
    call: "https://teams.microsoft.com/l/meetup-join/x",
    answer: "waiting",
    organizer: "lead@x.org",
    repeats: true,
  });
  expect(holiday).toMatchObject({
    allDay: true,
    mine: true,
    answer: "",
    start: new Date(2026, 11, 24).getTime(),
  });
  const graph = w.world.requests.find((r) => r.url.includes("/calendarView"));
  expect(graph?.headers.get("prefer")).toBe('outlook.timezone="UTC"');
  expect(graph?.headers.get("authorization")).toBe("Bearer m-at2");

  const imap = await w.one("gmail");
  expect(await w.server.run(syncCalendar, { input: { account: imap } })).toBe("off");
});

test("answering an invite: Google patches my answer, Graph accepts; missing and refused say so", async () => {
  const w = await world();
  const g = await w.one("google");
  await w.has(`${g}:m1`);
  const answer = (id: string, uid: string, said: "yes" | "no" | "maybe") =>
    w.tab.run(mail.api["invite.answer"], { input: { id, uid, answer: said } });

  expect(await answer(`${g}:m1`, "inv-1@google.com", "yes")).toEqual({ kind: "answered" });
  expect(w.world.answered).toHaveLength(1);
  const [, event, body] = (w.world.answered[0] ?? "").split(/:(ev1):/);
  expect(event).toBe("ev1");
  expect(JSON.parse(body ?? "{}")).toEqual({
    attendees: [
      { email: "org@x.org" },
      { email: "ann@gmail.com", self: true, responseStatus: "accepted" },
    ],
  });
  expect(await answer(`${g}:m1`, "other@google.com", "no")).toEqual({ kind: "missing" });
  w.world.calendar = "denied";
  expect(await answer(`${g}:m1`, "inv-1@google.com", "maybe")).toEqual({ kind: "needs" });
  expect(await answer("g-none:m1", "inv-1@google.com", "yes")).toEqual({
    kind: "gone",
    id: "g-none:m1",
  });

  w.world.calendar = "on";
  const m = await w.one("microsoft");
  await w.has(`${m}:INBOX/11`);
  expect(await answer(`${m}:INBOX/11`, "inv-2", "maybe")).toEqual({ kind: "answered" });
  expect(w.world.answered.at(-1)).toBe("graph:e1/tentativelyAccept");
  w.world.calendar = "missing";
  expect(await answer(`${m}:INBOX/11`, "inv-2", "no")).toEqual({ kind: "missing" });
});

test("an answer asks for the calendar again, and waits its turn behind a running sync", async () => {
  const w = await world();
  const g = await w.one("google");
  await w.has(`${g}:m1`);
  const queue = w.server.resolve(throttle);
  const input = { id: `${g}:m1`, uid: "other@google.com", answer: "no" } as const;

  await until(() => queue.size() === 0);
  expect(await w.tab.run(mail.api["invite.answer"], { input })).toEqual({ kind: "missing" });

  await until(() => queue.size() === 0);
  w.world.broken = "stall";
  w.server.run(queueTask, { input: { task: { kind: "inbox", account: g }, priority: "view" } });
  expect(await w.tab.run(mail.api["invite.answer"], { input })).toEqual({ kind: "missing" });
  expect(queue.jobs()).toEqual({ pending: [`calendar:${g}`], running: [`inbox:${g}`] });
});

test("answering at once: the answer shows before the server replies, and goes back if it fails", async () => {
  const w = await world();
  const g = await w.one("google");
  await w.has(`${g}:m1`);
  const queue = w.server.resolve(throttle);
  const settled = async () => {
    await until(() => queue.size() === 0);
    await new Promise((r) => setTimeout(r, 20));
  };
  const go = async (uid: string, answer: "yes" | "no" | "maybe") => {
    await settled();
    return w.tab.run(hopeAnswer, { input: { id: `${g}:m1`, uid, answer } });
  };

  await settled();
  const going = w.tab.run(hopeAnswer, {
    input: { id: `${g}:m1`, uid: "inv-1@google.com", answer: "yes" },
  });
  expect(w.tab.resolve(said)).toEqual({ "inv-1@google.com": "yes" });
  expect(await going).toBe("answered");
  expect(w.tab.resolve(said)).toEqual({ "inv-1@google.com": "yes" });

  expect(await go("inv-1@google.com", "no").then(() => go("other", "maybe"))).toBe("missing");
  expect(w.tab.resolve(said)).toEqual({ "inv-1@google.com": "no" });
  expect(w.tab.resolve(hopes).notice.text).toContain("not in your calendar");

  w.world.calendar = "denied";
  expect(await go("inv-1@google.com", "maybe")).toBe("needs");
  expect(w.tab.resolve(said)).toEqual({ "inv-1@google.com": "no" });
  await settled();
  expect(await w.tab.run(hopeAnswer, { input: { id: "g-none:m1", uid: "u", answer: "yes" } })).toBe(
    "gone",
  );
  expect(w.tab.resolve(hopes).notice.text).toBe("This mail is gone.");
});
