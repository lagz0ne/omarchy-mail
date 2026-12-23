import { useData } from "@tinkered/react";
import { memo } from "react";

import { RepeatIcon, VideoIcon } from "@/ui/icons";

import { answerWords, calendarDates, Connect } from "./calendar";
import { type Account, type CalendarStateRow, type EventRow, mailBoard } from "./contract";
import { AccountFace } from "./face";
import { Notice } from "./inbox";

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
