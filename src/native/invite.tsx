/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";

import { type Account, mailBoard, type Opened } from "@/mail/contract";
import { hopeAnswer, said, signIn } from "@/mail/hope";
import { followLink } from "@/mail/links";

import { column, looks, row } from "./look";
import { Face, Icon, Key, type IconName } from "./parts";
import { words } from "./words";

type Invite = NonNullable<Opened["invite"]>;

function Day({ at }: { at: number }) {
  const look = useData(looks);
  const say = useData(words({}));
  return (
    <div
      style={{
        ...column,
        flexShrink: 0,
        alignItems: "center",
        width: 44,
        height: 47,
        gap: 4,
        paddingTop: 4,
        borderRadius: look.r.md,
        backgroundColor: look.raised,
        boxShadow: look.hairline,
      }}
    >
      <text style={{ color: look.warm, fontSize: 11, lineHeight: 11, fontWeight: 600 }}>
        {say.month(at)}
      </text>
      <text style={{ color: look.fg, fontSize: 22, lineHeight: 22, fontWeight: 700 }}>
        {String(new Date(at).getDate())}
      </text>
    </div>
  );
}

function Fact({ icon, children }: { icon: IconName; children: string }) {
  const look = useData(looks);
  return (
    <div style={{ ...row, gap: 4 }}>
      <Icon name={icon} size={12} color={look.text3} />
      <text style={{ color: look.text3, fontSize: 12, lineHeight: 18 }}>{children}</text>
    </div>
  );
}

function Details({ id, invite }: { id: string; invite: Invite }) {
  const look = useData(looks);
  const open = useRun(followLink);
  const { call, location, repeats } = invite;
  const where = location === call ? "" : location;
  if (!repeats && !where && !call) return null;

  return (
    <div style={{ ...row, flexWrap: "wrap", columnGap: 12, rowGap: 4 }}>
      {repeats ? <Fact icon="Repeat">{repeats}</Fact> : null}
      {where ? <Fact icon="Pin">{where}</Fact> : null}
      {call ? (
        <div
          testId="join"
          role="button"
          aria-label="Join"
          onClick={() => open.run({ input: { url: call, id } })}
          style={{ ...row, gap: 4, cursor: "pointer" }}
        >
          <Icon name="Video" size={12} color={look.fg} />
          <text
            style={{
              color: look.fg,
              fontSize: 12,
              lineHeight: 18,
              fontWeight: 600,
              hover: { color: look.warm },
            }}
          >
            Join
          </text>
        </div>
      ) : null}
    </div>
  );
}

function People({ invite }: { invite: Invite }) {
  const look = useData(looks);
  const say = useData(words({}));
  if (invite.attendees.length === 0) return null;

  return (
    <div style={{ ...row, gap: 12 }}>
      <div style={{ ...row, flexShrink: 0, paddingLeft: 9 }}>
        {invite.attendees.slice(0, 5).map((p, i) => (
          <div key={p.address} style={{ marginLeft: i ? -9 : 0 }}>
            <Face address={p.address} name={p.name} size={14} ring={look.up} />
          </div>
        ))}
      </div>
      <text style={{ color: look.text3, fontSize: 12, lineHeight: 18 }}>{say.guests(invite)}</text>
    </div>
  );
}

const answerWords = { yes: "Yes", maybe: "Maybe", no: "No" } as const;

function Answers({ id, invite, account }: { id: string; invite: Invite; account: Account }) {
  const look = useData(looks);
  const answer = useRun(hopeAnswer);
  const { uid } = invite;
  const kept = useData(said, (s) => s[uid]);
  const events = useData(mailBoard.events.where({}));
  const event = events.find((e) => e.account === account.id && e.uid === uid);
  const mine = kept ?? (event?.answer || invite.mine);

  return (
    <div
      style={{
        ...row,
        flexShrink: 0,
        gap: 2,
        padding: 2,
        borderRadius: look.r.md,
        backgroundColor: look.raised,
        boxShadow: look.hairline,
      }}
    >
      {(["yes", "maybe", "no"] as const).map((a) => (
        <div
          key={a}
          testId={`answer-${a}`}
          role="button"
          aria-label={answerWords[a]}
          onClick={() => (mine === a ? undefined : answer.run({ input: { id, uid, answer: a } }))}
          style={{
            ...row,
            height: 26,
            paddingLeft: 13,
            paddingRight: 13,
            borderRadius: look.r.md,
            cursor: "pointer",
            userSelect: "none",
            ...look.segment[mine === a ? "on" : "off"].box,
          }}
        >
          <text
            style={{
              ...look.segment[mine === a ? "on" : "off"].text,
              ...(mine === "yes" && a === "yes" ? { color: look.warm } : {}),
            }}
          >
            {answerWords[a]}
          </text>
        </div>
      ))}
    </div>
  );
}

function Reply({ id, invite, account }: { id: string; invite: Invite; account?: Account }) {
  const begin = useRun(signIn);
  const states = useData(mailBoard.calendarStates.where({}));
  if (!account || account.provider === "gmail" || !invite.uid) return null;

  if (states.find((c) => c.account === account.id)?.state === "needs") {
    return (
      <Key
        id="connect"
        icon="Calendar"
        onClick={() => begin.run({ input: { provider: account.provider } })}
      >
        Connect calendar
      </Key>
    );
  }
  return <Answers id={id} invite={invite} account={account} />;
}

function Title({ children, gone }: { children: string; gone: boolean }) {
  const look = useData(looks);
  const drawn = gone
    ? ({ color: look.text3, textDecoration: "line-through" } as const)
    : ({ color: look.fg } as const);
  return (
    <div style={{ ...row, gap: 8 }}>
      <text style={{ minWidth: 0, fontSize: 15, lineHeight: 22.5, fontWeight: 700, ...drawn }}>
        {children}
      </text>
      {gone ? (
        <text style={{ color: look.warm, fontSize: 11, lineHeight: 16.5, fontWeight: 600 }}>
          Cancelled
        </text>
      ) : null}
    </div>
  );
}

export function InviteCard({
  message,
  account,
}: {
  message: Opened;
  account: Account | undefined;
}) {
  const look = useData(looks);
  const say = useData(words({}));
  const { id, invite } = message;
  if (!invite) return null;

  const theirs = invite.allDay ? "" : say.theirs(invite.start, invite.zone);
  return (
    <div
      testId="invite"
      style={{
        display: "flex",
        alignItems: "flex-start",
        flexShrink: 0,
        gap: 16,
        paddingTop: 12,
        paddingBottom: 12,
        paddingLeft: 16,
        paddingRight: 16,
        borderBottomWidth: 1,
        borderColor: look.soft,
      }}
    >
      <Day at={invite.start} />
      <div style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 4 }}>
        <Title gone={invite.method === "cancel"}>{invite.title || message.subject}</Title>
        <div style={{ ...row, flexWrap: "wrap", gap: 4 }}>
          <text style={{ color: look.text2, fontSize: 13, lineHeight: 19.5 }}>
            {say.invite(invite)}
          </text>
          {theirs ? (
            <text style={{ color: look.text3, fontSize: 12, lineHeight: 19.5 }}>
              {`· ${theirs} there`}
            </text>
          ) : null}
        </div>
        <Details id={id} invite={invite} />
        <People invite={invite} />
      </div>
      {invite.method === "request" ? <Reply id={id} invite={invite} account={account} /> : null}
    </div>
  );
}
