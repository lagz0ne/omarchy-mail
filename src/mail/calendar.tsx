import { resource } from "@tinkered/core";
import { useData, useRun } from "@tinkered/react";
import { memo } from "react";

import { CalendarIcon, PinIcon, RepeatIcon, VideoIcon } from "@/ui/icons";

import {
  type Account,
  type Answer,
  type CalendarStateRow,
  type EventRow,
  type Invite,
  mailBoard,
  type Opened,
} from "./contract";
import { AccountFace, Face } from "./face";
import { hopeAnswer, said, signIn } from "./hope";
import { Notice } from "./inbox";

const dayMs = 86_400_000;

export const calendarDates = resource({
  label: "ui.calendarDates",
  config: {},
  factory: () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
    const date = new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    const month = new Intl.DateTimeFormat(undefined, { month: "short" });
    const here = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zoned = new Map<string, Intl.DateTimeFormat | null>();

    return {
      today,
      here,
      time: (at: number) => time.format(at),
      date: (at: number) => date.format(at),
      month: (at: number) => month.format(at),
      dayOf: (at: number) => {
        const d = new Date(at);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      },
      head: (day: number) => {
        const near = { [today]: "Today", [today + dayMs]: "Tomorrow" }[day];
        return near ? `${near} · ${date.format(day)}` : date.format(day);
      },
      theirs: (at: number, zone: string) => {
        if (!zone || zone === here) return "";
        if (!zoned.has(zone)) {
          try {
            const options = { hour: "2-digit", minute: "2-digit", timeZoneName: "short" } as const;
            zoned.set(zone, new Intl.DateTimeFormat(undefined, { ...options, timeZone: zone }));
          } catch {
            zoned.set(zone, null);
          }
        }
        return zoned.get(zone)?.format(at) ?? "";
      },
    };
  },
});

const answerWords: Record<Answer, string> = {
  yes: "Going",
  maybe: "Maybe",
  no: "Not going",
  waiting: "Needs answer",
};

function When({ invite }: { invite: Invite }) {
  const at = useData(calendarDates);
  const sameDay = at.dayOf(invite.start) === at.dayOf(invite.end - 1);
  if (invite.allDay) {
    const last = invite.end - dayMs;
    return (
      <p className="invite-when" data-ui="when">
        {at.date(invite.start)}
        {last > invite.start ? ` – ${at.date(last)}` : ""} · all day
      </p>
    );
  }
  const theirs = at.theirs(invite.start, invite.zone);

  return (
    <p className="invite-when" data-ui="when">
      {at.date(invite.start)} · {at.time(invite.start)} –{" "}
      {sameDay ? at.time(invite.end) : `${at.date(invite.end)} ${at.time(invite.end)}`}
      {theirs && <small title={`In ${invite.zone}`}> · {theirs} there</small>}
    </p>
  );
}

function Details({ invite }: { invite: Invite }) {
  if (!invite.repeats && !invite.location && !invite.call) return null;

  return (
    <p className="invite-meta" data-ui="details">
      {invite.repeats && (
        <span data-ui="repeats">
          <RepeatIcon />
          {invite.repeats}
        </span>
      )}
      {invite.location && invite.location !== invite.call && (
        <span data-ui="where">
          <PinIcon />
          {invite.location}
        </span>
      )}
      {invite.call && (
        <a className="join" href={invite.call} target="_blank" rel="noreferrer" data-ui="join">
          <VideoIcon />
          Join
        </a>
      )}
    </p>
  );
}

function People({ invite }: { invite: Invite }) {
  const counts = (["yes", "maybe", "no", "waiting"] as const)
    .map((a) => [a, invite.attendees.filter((p) => p.answer === a).length] as const)
    .filter(([, n]) => n > 0)
    .map(
      ([a, n]) =>
        `${n} ${{ yes: "going", maybe: "maybe", no: "not going", waiting: "waiting" }[a]}`,
    );
  const by = invite.organizer.name || invite.organizer.address;

  return (
    <p className="invite-people" data-ui="people">
      <span className="stack" aria-hidden="true">
        {invite.attendees.slice(0, 5).map((p) => (
          <Face key={p.address} address={p.address} name={p.name} size="xs" />
        ))}
      </span>
      <span>
        {by && <>From {by}</>}
        {by && counts.length > 0 && " · "}
        {counts.join(" · ")}
      </span>
    </p>
  );
}

function Connect({ account }: { account: Account }) {
  const begin = useRun(signIn);

  return (
    <button
      type="button"
      className="key"
      title={`Sign in to ${account.email} again and allow its calendar`}
      data-ui="connect"
      onClick={() => begin.run({ input: { provider: account.provider } })}
    >
      <CalendarIcon />
      Connect calendar
    </button>
  );
}

function Reply({
  message,
  invite,
  account,
  state,
}: {
  message: Opened;
  invite: Invite;
  account: Account | undefined;
  state: CalendarStateRow | undefined;
}) {
  if (!account || account.provider === "gmail" || !invite.uid) return null;
  if (state?.state === "needs") return <Connect account={account} />;

  return <Answers id={message.id} invite={invite} account={account} />;
}

function Answers({ id, invite, account }: { id: string; invite: Invite; account: Account }) {
  const answer = useRun(hopeAnswer);
  const kept = useData(said, (s) => s[invite.uid]);
  const event = useData(mailBoard.events.where({})).find(
    (e) => e.account === account.id && e.uid === invite.uid,
  );
  const mine = kept ?? (event?.answer || invite.mine);

  return (
    <div className="reply" role="group" aria-label="Your answer" data-ui="reply">
      {(["yes", "maybe", "no"] as const).map((a) => (
        <button
          key={a}
          type="button"
          className={`key${mine === a ? " on" : ""}`}
          aria-pressed={mine === a}
          data-answer={a}
          data-ui={a}
          onClick={() => mine !== a && answer.run({ input: { id, uid: invite.uid, answer: a } })}
        >
          {{ yes: "Yes", maybe: "Maybe", no: "No" }[a]}
        </button>
      ))}
    </div>
  );
}

export function InviteCard({ message }: { message: Opened }) {
  const at = useData(calendarDates);
  const owner = message.id.slice(0, message.id.indexOf(":"));
  const account = useData(mailBoard.accounts.where({})).find((a) => a.id === owner);
  const state = useData(mailBoard.calendarStates.where({})).find((s) => s.account === owner);
  const invite = message.invite;
  if (!invite) return null;
  const gone = invite.method === "cancel";

  return (
    <section className={gone ? "invite cancelled" : "invite"} aria-label="Meeting" data-ui="invite">
      <div className="invite-day" aria-hidden="true" data-ui="day">
        <small>{at.month(invite.start)}</small>
        <b>{new Date(invite.start).getDate()}</b>
      </div>
      <div className="invite-main" data-ui="main">
        <h3>
          {invite.title || message.subject}
          {gone && <small className="label warn">Cancelled</small>}
        </h3>
        <When invite={invite} />
        <Details invite={invite} />
        {invite.attendees.length > 0 && <People invite={invite} />}
      </div>
      {invite.method === "request" && (
        <Reply message={message} invite={invite} account={account} state={state} />
      )}
    </section>
  );
}

function EventTime({ event }: { event: EventRow }) {
  const at = useData(calendarDates);
  if (event.allDay) {
    return (
      <span className="event-time" data-ui="time">
        All day
      </span>
    );
  }

  return (
    <span className="event-time" data-ui="time">
      {at.time(event.start)}
      <small>{at.time(event.end)}</small>
    </span>
  );
}

function EventSide({ event, account }: { event: EventRow; account: Account | undefined }) {
  const ask = event.answer && event.answer !== "yes" ? event.answer : "";

  return (
    <span className="event-side" data-ui="side">
      {ask && (
        <small className={`answer ${ask}`} data-ui="answer">
          {answerWords[ask]}
        </small>
      )}
      {event.call && (
        <a
          className="icon-key join"
          href={event.call}
          target="_blank"
          rel="noreferrer"
          title="Join the call"
          data-ui="join"
        >
          <VideoIcon />
        </a>
      )}
      {account && <AccountFace account={account} size="xs" />}
    </span>
  );
}

const EventItem = memo(function EventItem({
  event,
  account,
  now,
}: {
  event: EventRow;
  account: Account | undefined;
  now: number;
}) {
  const marks = {
    now: event.start <= now && now < event.end && !event.allDay,
    past: event.end <= now,
    declined: event.answer === "no",
  };
  const kind = ["event", ...Object.entries(marks).flatMap(([k, on]) => (on ? [k] : []))];
  const where = [event.location, event.calendarName].filter(Boolean).join(" · ");

  return (
    <li className={kind.join(" ")} data-ui="event" data-key={`${event.account}/${event.id}`}>
      <EventTime event={event} />
      <span className="event-bar" style={{ background: event.color || undefined }} />
      <span className="event-main" data-ui="main">
        <b>{event.title || "(no title)"}</b>
        <small>
          {where}
          {event.repeats && <RepeatIcon />}
        </small>
      </span>
      <EventSide event={event} account={account} />
    </li>
  );
});

function Connects({
  accounts,
  states,
}: {
  accounts: readonly Account[];
  states: readonly CalendarStateRow[];
}) {
  const asks = accounts.filter((a) => {
    const s = states.find((one) => one.account === a.id)?.state;
    return s === "needs" || s === "failed";
  });
  if (asks.length === 0) return null;

  return (
    <ul className="connects" data-ui="connects">
      {asks.map((a) => {
        const state = states.find((s) => s.account === a.id);
        return (
          <li key={a.id} data-ui="connect-row" data-key={a.id}>
            <AccountFace account={a} size="sm" />
            <span>
              <b>{a.email}</b>
              <small>
                {state?.state === "needs"
                  ? "Its calendar is not connected yet."
                  : `Could not read its calendar: ${state?.error ?? ""}`}
              </small>
            </span>
            <Connect account={a} />
          </li>
        );
      })}
    </ul>
  );
}

export function CalendarPage() {
  const at = useData(calendarDates);
  const events = useData(mailBoard.events.where({}));
  const states = useData(mailBoard.calendarStates.where({}));
  const accounts = useData(mailBoard.accounts.where({}));
  const now = Date.now();
  const ahead = events
    .filter((e) => e.end > at.today)
    .toSorted((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
  const days = Map.groupBy(ahead, (e) => Math.max(at.dayOf(e.start), at.today));

  return (
    <section className="page calendar-page" aria-label="Calendar" data-ui="calendar">
      <header className="page-head" data-ui="calendar-head">
        <small className="label">
          {states.some((s) => s.state === "ok")
            ? `Next 60 days · ${ahead.length} ${ahead.length === 1 ? "event" : "events"}`
            : "No calendar connected yet"}
        </small>
        <h1>Calendar</h1>
      </header>
      <Connects accounts={accounts} states={states} />
      {ahead.length === 0 ? (
        <p className="quiet" data-ui="empty">
          Nothing coming up.
        </p>
      ) : (
        <ol className="agenda" data-ui="days">
          {[...days].map(([day, list]) => (
            <li
              key={day}
              className={day === at.today ? "day today" : "day"}
              data-ui="day"
              data-key={String(day)}
            >
              <h3>{at.head(day)}</h3>
              <ol className="day-events" data-ui="events">
                {list.map((e) => (
                  <EventItem
                    key={`${e.account}/${e.id}`}
                    event={e}
                    account={accounts.find((a) => a.id === e.account)}
                    now={now}
                  />
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
      <Notice />
    </section>
  );
}
