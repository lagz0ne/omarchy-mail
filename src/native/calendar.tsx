/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";
import { memo } from "react";

import { type Account, type EventRow, mailBoard } from "@/mail/contract";
import { signIn } from "@/mail/hope";
import { followLink } from "@/mail/links";

import { clip, column, row, useLook, tint } from "./look";
import { AccountFace, Icon, IconKey, Key, Label } from "./parts";

const dayMs = 86_400_000;

const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

const date = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
});

const dayOf = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const headOf = (day: number, today: number) => {
  const near = { [today]: "Today", [today + dayMs]: "Tomorrow" }[day];
  return near ? `${near} · ${date.format(day)}` : date.format(day);
};

const answers: Record<string, string> = {
  maybe: "Maybe",
  no: "Not going",
  waiting: "Needs answer",
};

function EventTime({ event }: { event: EventRow }) {
  const look = useLook();
  const until = event.allDay ? "" : time.format(event.end);
  return (
    <div style={{ ...column, width: 72, flexShrink: 0 }}>
      <text style={{ color: look.fg, fontSize: 12, lineHeight: 17, fontWeight: 600 }}>
        {event.allDay ? "All day" : time.format(event.start)}
      </text>
      {until ? (
        <text style={{ color: look.text3, fontSize: 11, lineHeight: 15 }}>{until}</text>
      ) : null}
    </div>
  );
}

function EventMain({ event }: { event: EventRow }) {
  const look = useLook();
  const where = [event.location, event.calendarName].filter(Boolean).join(" · ");
  return (
    <div style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0 }}>
      <text
        style={{
          ...clip,
          color: look.fg,
          fontSize: 13,
          lineHeight: 19,
          fontWeight: 700,
          textDecoration: event.answer === "no" ? "line-through" : "none",
        }}
      >
        {event.title || "(no title)"}
      </text>
      <div style={{ ...row, gap: 6 }}>
        <text style={{ ...clip, color: look.text3, fontSize: 12, lineHeight: 17 }}>{where}</text>
        {event.repeats ? <Icon name="Repeat" size={11} color={look.text3} /> : null}
      </div>
    </div>
  );
}

function EventSide({ event, account }: { event: EventRow; account: Account | undefined }) {
  const look = useLook();
  const open = useRun(followLink);
  const ask = answers[event.answer];
  return (
    <>
      {ask ? (
        <Label color={event.answer === "waiting" ? look.warm : look.text3}>{ask}</Label>
      ) : null}
      {event.call ? (
        <IconKey
          id={`join-${event.id}`}
          icon="Video"
          onClick={() => open.run({ input: { url: event.call, id: "" } })}
        />
      ) : null}
      {account ? <AccountFace account={account} size={14} /> : null}
    </>
  );
}

const phaseOf = (event: EventRow, now: number) => {
  if (event.end <= now || event.answer === "no") return "faded";
  return event.start <= now && !event.allDay ? "going" : "ahead";
};

const EventItem = memo(function EventItem({
  event,
  account,
}: {
  event: EventRow;
  account: Account | undefined;
}) {
  const look = useLook();
  const phase = phaseOf(event, Date.now());
  const back = phase === "going" ? { backgroundColor: look.warmSoft } : tint(look);
  return (
    <div
      testId={`event-${event.id}`}
      style={{
        ...row,
        flexShrink: 0,
        gap: 12,
        minHeight: 46,
        paddingLeft: 12,
        paddingRight: 12,
        borderRadius: look.r.lg,
        opacity: phase === "faded" ? 0.5 : 1,
        ...back,
      }}
    >
      <EventTime event={event} />
      <div
        style={{
          width: 3,
          height: 30,
          flexShrink: 0,
          borderRadius: 2,
          backgroundColor: event.color || look.accent,
        }}
      />
      <EventMain event={event} />
      <EventSide event={event} account={account} />
    </div>
  );
});

function Connects({ accounts }: { accounts: readonly Account[] }) {
  const look = useLook();
  const states = useData(mailBoard.calendarStates.where({}));
  const begin = useRun(signIn);
  return (
    <>
      {accounts.map((a) => {
        const state = states.find((s) => s.account === a.id);
        if (state?.state !== "needs" && state?.state !== "failed") return null;
        return (
          <div
            key={a.id}
            style={{
              ...row,
              flexShrink: 0,
              gap: 10,
              padding: 12,
              borderRadius: look.r.lg,
              backgroundColor: look.veil1,
            }}
          >
            <AccountFace account={a} size={16} />
            <div style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0 }}>
              <text style={{ ...clip, color: look.fg, fontSize: 13, fontWeight: 700 }}>
                {a.email}
              </text>
              <Label style={clip}>
                {state.state === "needs"
                  ? "Its calendar is not connected yet."
                  : `Could not read its calendar: ${state.error}`}
              </Label>
            </div>
            <Key
              id={`connect-${a.id}`}
              icon="Calendar"
              onClick={() => begin.run({ input: { provider: a.provider } })}
            >
              Connect calendar
            </Key>
          </div>
        );
      })}
    </>
  );
}

export function CalendarPage() {
  const look = useLook();
  const events = useData(mailBoard.events.where({}));
  const states = useData(mailBoard.calendarStates.where({}));
  const accounts = useData(mailBoard.accounts.where({}));
  const today = dayOf(Date.now());
  const ahead = events
    .filter((e) => e.end > today)
    .toSorted((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
  const days = Map.groupBy(ahead, (e) => Math.max(dayOf(e.start), today));
  const above = states.some((s) => s.state === "ok")
    ? `Next 60 days · ${ahead.length} ${ahead.length === 1 ? "event" : "events"}`
    : "No calendar connected yet";

  return (
    <div
      testId="calendar-page"
      style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0, height: "100%", gap: 8 }}
    >
      <div style={{ ...column, flexShrink: 0, gap: 2, paddingTop: 15, paddingLeft: 4 }}>
        <Label>{above}</Label>
        <text style={{ color: look.fg, fontSize: 22, lineHeight: 26, fontWeight: 700 }}>
          Calendar
        </text>
      </div>
      <div
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          alignItems: "center",
          paddingTop: 12,
          paddingBottom: 12,
          borderRadius: look.r.xl,
          backgroundColor: look.surface,
          boxShadow: look.card,
          overflowX: "hidden",
          overflowY: "scroll",
          scrollbarColor: look.veil2,
          scrollbarWidth: 5,
        }}
      >
        <div
          style={{
            ...column,
            flexShrink: 0,
            width: "100%",
            maxWidth: 820,
            gap: 14,
            paddingLeft: 12,
            paddingRight: 12,
          }}
        >
          <Connects accounts={accounts} />
          {ahead.length === 0 ? <Label>Nothing coming up.</Label> : null}
          {[...days].map(([day, list]) => (
            <div key={day} style={{ ...column, flexShrink: 0, gap: 1 }}>
              <Label
                color={day === today ? look.warm : look.text3}
                style={{ paddingLeft: 12, paddingBottom: 4, fontWeight: 700 }}
              >
                {headOf(day, today)}
              </Label>
              {list.map((e) => (
                <EventItem
                  key={`${e.account}/${e.id}`}
                  event={e}
                  account={accounts.find((a) => a.id === e.account)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
