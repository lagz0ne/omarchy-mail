/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";
import { memo } from "react";

import { type Account, type EventRow, mailBoard } from "@/mail/contract";
import { signIn } from "@/mail/hope";
import { followLink } from "@/mail/links";

import { clip, column, row, looks } from "./look";
import { AccountFace, Icon, IconKey, Key, Label, Page } from "./parts";
import { words } from "./words";

const answers: Record<string, string> = {
  maybe: "Maybe",
  no: "Not going",
  waiting: "Needs answer",
};

function EventTime({ event }: { event: EventRow }) {
  const say = useData(words({}));
  const look = useData(looks);
  return (
    <div style={{ ...column, width: 52, flexShrink: 0 }}>
      <text style={{ color: look.text2, fontSize: 11, lineHeight: 16.5, fontWeight: 600 }}>
        {event.allDay ? "All day" : say.time(event.start)}
      </text>
      {event.allDay ? null : (
        <text style={{ color: look.text3, fontSize: 9, lineHeight: 14 }}>
          {say.time(event.end)}
        </text>
      )}
    </div>
  );
}

function EventMain({ event }: { event: EventRow }) {
  const look = useData(looks);
  const where = [event.location, event.calendarName].filter(Boolean).join(" · ");
  const drawn =
    event.answer === "no"
      ? ({ color: look.text3, textDecoration: "line-through" } as const)
      : ({ color: look.fg } as const);
  return (
    <div style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0 }}>
      <text style={{ ...clip, fontSize: 13, lineHeight: 19.5, fontWeight: 600, ...drawn }}>
        {event.title || "(no title)"}
      </text>
      <div style={{ ...row, gap: 4 }}>
        <text style={{ ...clip, color: look.text3, fontSize: 12, lineHeight: 18 }}>{where}</text>
        {event.repeats ? <Icon name="Repeat" size={12} color={look.text3} /> : null}
      </div>
    </div>
  );
}

function Ask({ answer }: { answer: EventRow["answer"] }) {
  const look = useData(looks);
  const ask = answers[answer];
  if (!ask) return null;

  if (answer !== "waiting") return <Label>{ask}</Label>;
  return (
    <div style={{ ...row, gap: 4 }}>
      <div style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: look.warm }} />
      <Label color={look.warm}>{ask}</Label>
    </div>
  );
}

function EventSide({ event, account }: { event: EventRow; account: Account | undefined }) {
  const open = useRun(followLink);
  return (
    <div style={{ ...row, flexShrink: 0, gap: 6 }}>
      <Ask answer={event.answer} />
      {event.call ? (
        <IconKey
          id={`join-${event.id}`}
          icon="Video"
          filled
          onClick={() => open.run({ input: { url: event.call, id: "" } })}
        />
      ) : null}
      {account ? <AccountFace account={account} size={14} /> : null}
    </div>
  );
}

const EventItem = memo(function EventItem({
  event,
  account,
}: {
  event: EventRow;
  account: Account | undefined;
}) {
  const look = useData(looks);
  const say = useData(words({}));
  const phase = say.phase(event, Date.now());
  const going = phase === "going";
  return (
    <div
      testId={`event-${event.id}`}
      style={{
        ...row,
        flexShrink: 0,
        gap: 12,
        minHeight: 44,
        paddingTop: 6,
        paddingBottom: 6,
        paddingLeft: 12,
        paddingRight: 12,
        borderRadius: look.r.lg,
        opacity: event.end <= Date.now() ? 0.5 : 1,
        ...(going
          ? { ...look.tint.on, boxShadow: { ...look.inner, spreadRadius: 1 } }
          : look.tint.off),
      }}
    >
      <EventTime event={event} />
      <div
        style={{
          width: 3,
          height: 37.5,
          flexShrink: 0,
          borderRadius: 2,
          backgroundColor: event.color || (going ? look.warm : look.text3),
        }}
      />
      <EventMain event={event} />
      <EventSide event={event} account={account} />
    </div>
  );
});

function Connects({ accounts }: { accounts: readonly Account[] }) {
  const look = useData(looks);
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
  const look = useData(looks);
  const events = useData(mailBoard.events.where({}));
  const states = useData(mailBoard.calendarStates.where({}));
  const accounts = useData(mailBoard.accounts.where({}));
  const say = useData(words({}));
  const today = new Date().setHours(0, 0, 0, 0);
  const ahead = events
    .filter((e) => e.end > today)
    .toSorted((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
  const days = Map.groupBy(ahead, (e) => Math.max(new Date(e.start).setHours(0, 0, 0, 0), today));
  const above = states.some((s) => s.state === "ok")
    ? `Next 60 days · ${ahead.length} ${ahead.length === 1 ? "event" : "events"}`
    : "No calendar connected yet";

  return (
    <Page
      id="calendar-page"
      head={
        <div
          style={{
            ...column,
            flexShrink: 0,
            gap: 2,
            paddingTop: 36,
            paddingBottom: 12,
            paddingLeft: 24,
          }}
        >
          <Label>{above}</Label>
          <text style={{ color: look.fg, fontSize: 15, lineHeight: 16.5, fontWeight: 700 }}>
            Calendar
          </text>
        </div>
      }
    >
      <div
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          gap: 16,
          paddingTop: 16,
          paddingBottom: 24,
          paddingLeft: 24,
          paddingRight: 24,
          overflowX: "hidden",
          overflowY: "scroll",
          scrollbarColor: look.veil2,
          scrollbarWidth: 5,
        }}
      >
        <Connects accounts={accounts} />
        {ahead.length === 0 ? (
          <text style={{ color: look.text3, fontSize: 13, lineHeight: 19.5 }}>
            Nothing coming up.
          </text>
        ) : null}
        {[...days].map(([day, list]) => (
          <div key={day} style={{ ...column, flexShrink: 0, gap: 2 }}>
            <text
              style={{
                paddingTop: 4,
                paddingBottom: 6,
                paddingLeft: 12,
                color: day === today ? look.warm : look.text3,
                fontSize: 11,
                lineHeight: 16.5,
                fontWeight: 700,
              }}
            >
              {say.day(day, today)}
            </text>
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
    </Page>
  );
}
