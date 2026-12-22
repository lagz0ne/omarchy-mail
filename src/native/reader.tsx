/** @jsxImportSource @gpuix/react */
import { useController, useData, useRun } from "@tinkered/react";
import { memo, type ReactNode, useEffect, useState } from "react";

import {
  type Account,
  type Address,
  mailApi,
  mailBoard,
  type Opened,
  type ThreadItem,
} from "@/mail/contract";
import { hopeAnswer, hopes, said, signIn } from "@/mail/hope";
import {
  chooseLink,
  followLink,
  hideLinkMenu,
  linkMenu,
  linkRemember,
  rememberLink,
  showLinkMenu,
} from "@/mail/links";
import { ui } from "@/ui";

import { DraftForm } from "./compose";
import { copyText, openUrl } from "./desktop";
import { clip, column, row, useLook } from "./look";
import { origin } from "./origin";
import { drawAhead, drawn, drawPage, pageKey, room } from "./pages";
import { AccountFace, Face, Icon, IconKey, Key, Label, TextLink, whenOf } from "./parts";
import { actOnMail, answerMail, leaveUnread, openMail, place, shown, stepThread } from "./place";
import { boxOf, folderNames } from "./rail";
import { useScale } from "./scale";

function Quiet({ title, text }: { title: string; text: string }) {
  const look = useLook();
  return (
    <div
      testId="reader-idle"
      style={{
        ...column,
        flexGrow: 1,
        height: "100%",
        gap: 13,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: look.r.xl,
        backgroundColor: look.surface,
        boxShadow: look.card,
      }}
    >
      <Label>{title}</Label>
      <text style={{ color: look.text3, fontSize: 13, maxWidth: 380 }}>{text}</text>
    </div>
  );
}

const settled = 10;

const Drawn = memo(function Drawn({
  id,
  srcdoc,
  text,
}: {
  id: string;
  srcdoc: string;
  text: string;
}) {
  const look = useLook();
  const scale = useScale();
  const draw = useRun(drawPage);
  const open = useRun(followLink);
  const menu = useRun(showLinkMenu);
  const ahead = useRun(drawAhead);
  const width = useData(room);
  const widen = useController(room);
  const key = pageKey(id, srcdoc, width, scale);
  const page = useData(drawn, (all) => all[key]);
  const fault = draw.isError ? "This mail could not be drawn" : "";

  useEffect(() => {
    if (!width) return;
    const wait = setTimeout(() => {
      void draw
        .runAsync({ input: { key, srcdoc, width, scale } })
        .then(() => ahead.run({ input: { id, scale } }))
        .catch(() => undefined);
    }, settled);
    return () => clearTimeout(wait);
  }, [key]);

  const k = page && width ? Math.min(1, width / page.width) : 1;
  return (
    <div
      onLayout={(event) => widen.set(Math.floor((event.width ?? 0) - 12))}
      style={{
        ...column,
        flexGrow: 1,
        minHeight: 0,
        marginLeft: 6,
        marginRight: 6,
        paddingTop: 8,
        paddingBottom: 8,
        paddingLeft: 6,
        paddingRight: 6,
        borderRadius: look.r.md,
        backgroundColor: page ? "#ffffff" : look.surface,
      }}
    >
      {page ? (
        <div
          testId="drawn"
          style={{
            flexGrow: 1,
            minHeight: 0,
            overflowX: "hidden",
            overflowY: "scroll",
            scrollbarColor: "#00000033",
            scrollbarWidth: 5,
          }}
        >
          <div style={{ position: "relative", width: page.width * k, height: page.height * k }}>
            {page.tiles.map((t) => (
              <img
                key={t.y}
                src={t.src}
                objectFit="fill"
                style={{
                  position: "absolute",
                  left: 0,
                  top: t.y * k,
                  width: page.width * k,
                  height: t.h * k,
                }}
              />
            ))}
            {page.links.map((l, i) => (
              <div
                key={i}
                testId={`link-${i}`}
                onClick={(event) =>
                  event.modifiers?.shift
                    ? menu.run({ input: { url: l.href, id, x: event.x ?? 0, y: event.y ?? 0 } })
                    : open.run({ input: { url: l.href, id } })
                }
                onAuxClick={(event) =>
                  menu.run({ input: { url: l.href, id, x: event.x ?? 0, y: event.y ?? 0 } })
                }
                style={{
                  position: "absolute",
                  left: l.x * k,
                  top: l.y * k,
                  width: l.w * k,
                  height: l.h * k,
                  borderRadius: 3,
                  cursor: "pointer",
                  hover: { backgroundColor: look.warmSoft },
                }}
              />
            ))}
          </div>
        </div>
      ) : (
        <div
          style={{
            ...column,
            flexGrow: 1,
            minHeight: 0,
            gap: 10,
            padding: 16,
            overflowX: "hidden",
            overflowY: "scroll",
          }}
        >
          {fault ? <Label color={look.warm}>{fault}</Label> : null}
          {text.split(/\n{2,}/).map((part, i) => (
            <text key={i} style={{ color: look.text2, fontSize: 13, lineHeight: 21 }}>
              {part}
            </text>
          ))}
        </div>
      )}
    </div>
  );
});

function People({ list, me, alias }: { list: readonly Address[]; me: string; alias: string }) {
  const look = useLook();
  const names = list.slice(0, 3).map((p) => {
    const address = p.address.toLowerCase();
    if (alias && address === alias.toLowerCase()) return alias.slice(0, alias.indexOf("@"));
    return address === me ? "me" : p.name || p.address;
  });
  const rest = list.length - names.length;
  return (
    <text style={{ ...clip, color: look.text2, fontSize: 12, lineHeight: 18 }}>
      {names.join(" · ") + (rest > 0 ? ` · +${rest}` : "")}
    </text>
  );
}

function Who({
  item,
  mark,
  alias,
  n,
}: {
  item: ThreadItem;
  mark: Account | undefined;
  alias: string;
  n: string;
}) {
  const look = useLook();
  const sender = item.fromName || item.fromAddr;
  const me = mark?.email.toLowerCase() ?? "";
  return (
    <div
      style={{
        ...row,
        flexShrink: 0,
        gap: 8,
        paddingTop: 12,
        paddingBottom: 8,
        paddingLeft: 16,
        paddingRight: 16,
      }}
    >
      <Face address={item.fromAddr} name={sender} size={34} radius={look.r.ctl} />
      <div style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 2 }}>
        <div style={{ ...row, gap: 6 }}>
          <text
            style={{ ...clip, color: look.fg, fontSize: 13, lineHeight: 19.5, fontWeight: 700 }}
          >
            {sender}
          </text>
          <text
            style={{
              ...clip,
              flexGrow: 1,
              flexBasis: 0,
              color: look.text3,
              fontSize: 11,
              lineHeight: 19.5,
            }}
          >
            {item.fromAddr}
          </text>
          <text style={{ flexShrink: 0, color: look.text3, fontSize: 12, lineHeight: 18 }}>
            {whenOf(item.date)}
          </text>
          {n ? (
            <text style={{ flexShrink: 0, paddingLeft: 8, color: look.text3, fontSize: 11 }}>
              {n}
            </text>
          ) : null}
        </div>
        {item.to.length + item.cc.length > 0 ? (
          <div style={{ ...row, gap: 6 }}>
            {mark ? <AccountFace account={mark} size={14} /> : null}
            <People list={item.to} me={me} alias={alias} />
            {item.cc.length > 0 ? (
              <>
                <div
                  style={{
                    flexShrink: 0,
                    paddingLeft: 4,
                    paddingRight: 4,
                    borderRadius: 4,
                    backgroundColor: look.veil1,
                  }}
                >
                  <Label>cc</Label>
                </div>
                <People list={item.cc} me={me} alias={alias} />
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Strip({ children, id }: { children: ReactNode; id: string }) {
  const look = useLook();
  return (
    <div
      testId={id}
      style={{
        ...row,
        flexShrink: 0,
        flexWrap: "wrap",
        gap: 10,
        marginLeft: 6,
        marginRight: 6,
        marginBottom: 6,
        padding: 10,
        borderRadius: look.r.md,
        backgroundColor: look.veil1,
      }}
    >
      {children}
    </div>
  );
}

function Finds({ message }: { message: Opened }) {
  const look = useLook();
  const { finds } = message;
  const copy = useRun(mailApi["code.copy"]);
  const open = useRun(followLink);
  if (!finds.code && !finds.link) return null;
  const { link } = finds;

  return (
    <Strip id="finds">
      {finds.code ? (
        <>
          <Label>{finds.codeBy || "Guess"}</Label>
          <text style={{ color: look.fg, fontSize: 15, lineHeight: 22, fontWeight: 700 }}>
            {finds.code}
          </text>
          <Key id="copy-code" icon="Copy" onClick={() => copy.run({ input: { code: finds.code } })}>
            {copy.isSuccess ? "Copied" : "Copy the code"}
          </Key>
        </>
      ) : null}
      {link ? (
        <Key
          id="sign-in"
          icon="Out"
          onClick={() => open.run({ input: { url: link.url, id: message.id } })}
        >
          {`Sign in at ${link.host}`}
        </Key>
      ) : null}
    </Strip>
  );
}

const inviteDay = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
});

const inviteTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

type Invite = NonNullable<Opened["invite"]>;

const whenIs = ({ allDay, start, end }: Invite) => {
  const day = inviteDay.format(start);
  if (allDay) return `${day} · all day`;
  return `${day} · ${inviteTime.format(start)} – ${inviteTime.format(end)}`;
};

function InviteFacts({ invite }: { invite: Invite }) {
  const look = useLook();
  const place = invite.location === invite.call ? "" : invite.location;
  const facts = [whenIs(invite), invite.repeats, place].filter(Boolean).join(" · ");
  const by = invite.organizer.name || invite.organizer.address;
  return (
    <div style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 180 }}>
      <text style={{ ...clip, color: look.fg, fontSize: 13, lineHeight: 19, fontWeight: 700 }}>
        {invite.method === "cancel" ? `Cancelled: ${invite.title}` : invite.title}
      </text>
      <text style={{ color: look.text2, fontSize: 12, lineHeight: 18 }}>{facts}</text>
      {by ? <Label>{`From ${by} · ${invite.attendees.length} invited`}</Label> : null}
    </div>
  );
}

const answerWords = { yes: "Going", maybe: "Maybe", no: "Not going" } as const;

function Answers({ id, invite, account }: { id: string; invite: Invite; account: Account }) {
  const answer = useRun(hopeAnswer);
  const begin = useRun(signIn);
  const { uid } = invite;
  const kept = useData(said, (s) => s[uid]);
  const events = useData(mailBoard.events.where({}));
  const states = useData(mailBoard.calendarStates.where({}));
  const event = events.find((e) => e.account === account.id && e.uid === uid);
  const mine = kept ?? (event?.answer || invite.mine);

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
  return (["yes", "maybe", "no"] as const).map((a) => (
    <Key
      key={a}
      id={`answer-${a}`}
      on={mine === a}
      onClick={() => answer.run({ input: { id, uid, answer: a } })}
    >
      {answerWords[a]}
    </Key>
  ));
}

function InviteCard({ message, account }: { message: Opened; account: Account | undefined }) {
  const look = useLook();
  const open = useRun(followLink);
  const { id, invite } = message;
  if (!invite) return null;

  const { uid, call, method } = invite;
  const asks = uid !== "" && method === "request";
  const answerer = asks && account?.provider !== "gmail" ? account : undefined;
  return (
    <Strip id="invite">
      <Icon name="Calendar" size={16} color={look.warm} />
      <InviteFacts invite={invite} />
      {call ? (
        <Key id="join" icon="Video" onClick={() => open.run({ input: { url: call, id } })}>
          Join
        </Key>
      ) : null}
      {answerer ? <Answers id={id} invite={invite} account={answerer} /> : null}
    </Strip>
  );
}

const sizeOf = (bytes: number) =>
  bytes < 1048576
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1048576).toFixed(1)} MB`;

const imageWords = (n: number, domain: string, state: "trusted" | "hidden" | "shown") =>
  ({
    trusted: `Images from ${domain}`,
    hidden: `${n} ${n === 1 ? "image" : "images"} hidden`,
    shown: "Images shown",
  })[state];

function Images({ message }: { message: Opened }) {
  const look = useLook();
  const images = useData(place, (p) => p.images);
  const reopen = useRun(openMail);
  const trust = useRun(mailApi["image.trust"]);
  const { id, remote, trusted, domain } = message;
  const plain = images ? "shown" : "hidden";
  const state = trusted ? "trusted" : plain;
  const flip = async () => {
    await trust.runAsync({ input: { domain, trust: !trusted } });
    reopen.run({ input: { id, images } });
  };

  return (
    <>
      <Icon name={trusted ? "Shield" : "Image"} size={13} color={look.text3} />
      <Label style={{ fontWeight: 400 }}>{imageWords(remote, domain, state)}</Label>
      {state === "hidden" ? (
        <TextLink id="show-images" onClick={() => reopen.run({ input: { id, images: true } })}>
          Show
        </TextLink>
      ) : null}
      {domain ? (
        <TextLink id="trust" onClick={() => void flip()}>
          {trusted ? "Stop" : `Always from ${domain}`}
        </TextLink>
      ) : null}
    </>
  );
}

function Foot({ message }: { message: Opened }) {
  const show = useRun(openUrl);
  const { id, remote, attachments } = message;
  if (attachments.length === 0 && remote === 0) return <div style={{ height: 6 }} />;

  return (
    <div
      style={{ ...row, flexShrink: 0, minHeight: 38, gap: 10, paddingLeft: 14, paddingRight: 14 }}
    >
      {attachments.map((a) => (
        <Key
          key={a.part}
          id={`file-${a.part}`}
          icon="Clip"
          onClick={() =>
            show.run({ input: { url: `${origin}/api/att/${encodeURIComponent(id)}/${a.part}` } })
          }
        >
          {`${a.name} · ${sizeOf(a.size)}`}
        </Key>
      ))}
      {remote > 0 ? <Images message={message} /> : null}
    </div>
  );
}

function MoveTo({ message }: { message: Opened }) {
  const look = useLook();
  const act = useRun(actOnMail);
  const box = useData(place, (p) => p.box);
  const [open, setOpen] = useState(false);
  const account = message.id.slice(0, message.id.indexOf(":"));
  const folders = useData(mailBoard.folders.where({})).filter(
    (f) => f.account === account && boxOf(f) !== box && !(box === "all" && f.id === "INBOX"),
  );

  return (
    <div style={{ position: "relative" }}>
      <div
        testId="move"
        onClick={() => setOpen(!open)}
        style={{
          ...row,
          height: 26,
          gap: 4,
          paddingLeft: 8,
          paddingRight: 8,
          borderRadius: look.r.md,
          cursor: "pointer",
          userSelect: "none",
          hover: { backgroundColor: look.veil1 },
        }}
      >
        <text style={{ color: look.text2, fontSize: 12, lineHeight: 18 }}>Move…</text>
      </div>
      {open ? (
        <anchored
          deferred
          side="bottom"
          align="end"
          offset={{ x: 0, y: 6 }}
          style={{ backgroundColor: look.raised, borderRadius: look.r.lg }}
        >
          <div
            onMouseDownOutside={() => setOpen(false)}
            style={{
              ...column,
              width: 220,
              maxHeight: 360,
              padding: 6,
              overflowY: "scroll",
              borderRadius: look.r.lg,
              backgroundColor: look.raised,
              boxShadow: look.float,
            }}
          >
            {folders.map((f) => (
              <div
                key={f.id}
                testId={`move-${f.id}`}
                onClick={() => {
                  setOpen(false);
                  act.run({ input: { action: "move", to: f.id } });
                }}
                style={{
                  flexShrink: 0,
                  paddingTop: 5,
                  paddingBottom: 5,
                  paddingLeft: 8,
                  paddingRight: 8,
                  borderRadius: look.r.ctl,
                  cursor: "pointer",
                  hover: { backgroundColor: look.raisedMore },
                }}
              >
                <text style={{ ...clip, color: look.fg, fontSize: 12, lineHeight: 18 }}>
                  {folderNames[f.kind] || f.name}
                </text>
              </div>
            ))}
          </div>
        </anchored>
      ) : null}
    </div>
  );
}

function Tools({ message }: { message: Opened }) {
  const look = useLook();
  const act = useRun(actOnMail);
  const answer = useRun(answerMail);
  const unread = useRun(leaveUnread);
  const wide = useRun(ui.toggleWide);
  const starred = useData(hopes, (h) => h.starred[message.id]) ?? message.starred;
  const sep = (
    <div
      style={{ width: 1, height: 14, marginLeft: 4, marginRight: 4, backgroundColor: look.edge }}
    />
  );

  return (
    <div style={{ ...row, flexShrink: 0, gap: 2 }}>
      <IconKey id="reply" icon="Reply" onClick={() => answer.run({ input: { mode: "reply" } })} />
      <IconKey
        id="reply-all"
        icon="ReplyAll"
        off={message.to.length + message.cc.length < 2}
        onClick={() => answer.run({ input: { mode: "all" } })}
      />
      <IconKey
        id="forward"
        icon="Forward"
        onClick={() => answer.run({ input: { mode: "forward" } })}
      />
      {sep}
      <IconKey
        id="star"
        icon="Star"
        on={starred}
        onClick={() => act.run({ input: { action: "star" } })}
      />
      <IconKey id="unread" icon="Unread" onClick={() => unread.run()} />
      {sep}
      <IconKey
        id="archive"
        icon="Archive"
        onClick={() => act.run({ input: { action: "archive" } })}
      />
      <IconKey id="trash" icon="Trash" onClick={() => act.run({ input: { action: "trash" } })} />
      <IconKey id="spam" icon="Spam" onClick={() => act.run({ input: { action: "spam" } })} />
      <MoveTo message={message} />
      {sep}
      <IconKey id="wide" icon="Wide" onClick={() => wide.run()} />
    </div>
  );
}

function Beside({ item, by, width }: { item: ThreadItem; by: 1 | -1; width: number }) {
  const look = useLook();
  const go = useRun(stepThread);
  return (
    <div
      testId={by < 0 ? "thread-prev" : "thread-next"}
      onClick={() => go.run({ input: { by } })}
      style={{
        ...column,
        flexShrink: 0,
        width,
        height: "100%",
        gap: 6,
        padding: 10,
        alignItems: "center",
        borderRadius: look.r.lg,
        backgroundColor: look.up,
        boxShadow: look.card,
        opacity: 0.72,
        cursor: "pointer",
        userSelect: "none",
        overflow: "hidden",
        hover: { opacity: 1 },
      }}
    >
      <Face
        address={item.fromAddr}
        name={item.fromName || item.fromAddr}
        size={28}
        radius={look.r.ctl}
      />
      <Label style={{ ...clip, maxWidth: width - 12 }}>{whenOf(item.date)}</Label>
      <Icon name="Step" size={12} color={look.text3} />
    </div>
  );
}

const aroundOf = ({ id, thread }: Opened) => {
  const at = thread.findIndex((t) => t.id === id);
  if (at < 0) return { prev: undefined, next: undefined, n: "" };
  return { prev: thread[at - 1], next: thread[at + 1], n: `${at + 1}/${thread.length}` };
};

function Message({ message }: { message: Opened }) {
  const look = useLook();
  const draft = useData(ui.draft);
  const owner = message.id.slice(0, message.id.indexOf(":"));
  const mark = useData(mailBoard.accounts.where({})).find((a) => a.id === owner);
  const { prev, next, n } = aroundOf(message);
  const self: ThreadItem = {
    id: message.id,
    fromName: message.from.name,
    fromAddr: message.from.address,
    date: message.date,
    unread: false,
    text: "",
    srcdoc: message.srcdoc,
    to: message.to,
    cc: message.cc,
  };

  return (
    <div
      testId="reader"
      style={{
        ...column,
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        height: "100%",
        borderRadius: look.r.xl,
        backgroundColor: look.up,
        boxShadow: look.lifted,
      }}
    >
      <div
        style={{
          ...row,
          height: 46,
          flexShrink: 0,
          gap: 12,
          paddingTop: 6,
          paddingBottom: 8,
          paddingLeft: 16,
          paddingRight: 8,
        }}
      >
        <text
          testId="subject"
          style={{
            ...clip,
            flexGrow: 1,
            flexBasis: 0,
            color: look.fg,
            fontSize: 15,
            lineHeight: 20,
            fontWeight: 700,
          }}
        >
          {message.subject || "(no subject)"}
        </text>
        <Tools message={message} />
      </div>
      <div
        style={{
          display: "flex",
          flexGrow: 1,
          minHeight: 0,
          gap: 8,
          paddingLeft: 6,
          paddingRight: 6,
          paddingBottom: 6,
        }}
      >
        {prev ? <Beside item={prev} by={-1} width={62} /> : null}
        <div
          style={{
            ...column,
            flexGrow: 1,
            flexBasis: 0,
            minWidth: 0,
            height: "100%",
            borderRadius: look.r.lg,
            backgroundColor: look.up,
            boxShadow: look.card,
          }}
        >
          <Who item={self} mark={mark} alias={message.alias} n={n} />
          <InviteCard message={message} account={mark} />
          <Finds message={message} />
          <Drawn key={message.id} id={message.id} srcdoc={message.srcdoc} text="" />
          <Foot message={message} />
        </div>
        {next ? <Beside item={next} by={1} width={62} /> : null}
      </div>
      {draft.phase !== "closed" && draft.reply === message.id ? <DraftForm draft={draft} /> : null}
    </div>
  );
}

export function LinkMenu() {
  const look = useLook();
  const copy = useRun(copyText);
  const menu = useData(linkMenu);
  const remember = useData(linkRemember);
  const targets = useData(mailBoard.targets.where({}));
  const choose = useRun(chooseLink);
  const hide = useRun(hideLinkMenu);
  const keep = useRun(rememberLink);
  if (!menu.url) return null;

  const host = URL.parse(menu.url)?.hostname ?? menu.url;
  const item = {
    ...row,
    flexShrink: 0,
    gap: 8,
    height: 30,
    paddingLeft: 8,
    paddingRight: 8,
    borderRadius: look.r.ctl,
    cursor: "pointer",
    hover: { backgroundColor: look.raisedMore },
  } as const;
  const words = { ...clip, color: look.fg, fontSize: 12, lineHeight: 18 };
  return (
    <anchored fill="window" style={{ backgroundColor: "transparent" }}>
      <div
        onClick={() => hide.run()}
        style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
      />
      <div
        testId="link-menu"
        style={{
          ...column,
          position: "absolute",
          left: Math.max(8, menu.x - 280),
          top: Math.max(8, menu.y - 40),
          width: 280,
          padding: 6,
          gap: 1,
          borderRadius: look.r.lg,
          backgroundColor: look.raised,
          boxShadow: look.float,
          userSelect: "none",
        }}
      >
        <Label style={{ ...clip, padding: 6 }}>{`Open ${host} in`}</Label>
        {targets.map((t) => (
          <div
            key={t.id}
            testId={`target-${t.id}`}
            onClick={() => choose.run({ input: { target: t.id, remember } })}
            style={item}
          >
            <Icon name="Out" size={12} />
            <text style={words}>{t.profile ? `${t.browser} · ${t.profile}` : t.browser}</text>
          </div>
        ))}
        <div style={{ ...row, gap: 4, padding: 4 }}>
          {(
            [
              ["none", "Once"],
              ["host", "Always here"],
              ["sender", "This sender"],
            ] as const
          ).map(([value, label]) => (
            <Key
              key={value}
              id={`remember-${value}`}
              on={remember === value}
              onClick={() => keep.run({ input: value })}
            >
              {label}
            </Key>
          ))}
        </div>
        <div
          testId="copy-link"
          onClick={() => {
            copy.run({ input: { text: menu.url } });
            hide.run();
          }}
          style={item}
        >
          <Icon name="Copy" size={12} />
          <text style={words}>Copy link</text>
        </div>
      </div>
    </anchored>
  );
}

export function Reader() {
  const now = useData(shown);
  const { state, message } = now;
  if (message) return <Message message={message} />;
  switch (state) {
    case "none":
    case "ready":
      return <Quiet title="No message" text="Pick one from the list." />;
    case "loading":
      return <Quiet title="Opening" text="" />;
    case "gone":
      return <Quiet title="Gone" text="This message is no longer in the box." />;
    case "failed":
      return (
        <Quiet
          title="Could not open"
          text="The mail could not be fetched from its provider. It will be tried again when you open it."
        />
      );
  }
}
