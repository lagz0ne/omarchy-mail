/** @jsxImportSource @gpuix/react */
import { useData, useResource, useRun } from "@tinkered/react";

import { type Account, mailApi, mailBoard } from "@/mail/contract";
import { ui } from "@/ui";

import { clip, column, row, looks } from "./look";
import { carried, dragAccount, dropAccount, grabAccount } from "./panes";
import { AccountFace, Badge, Icon, IconKey, type IconName, Label } from "./parts";
import { answerMail, place, showBox, showScreen } from "./place";
import { accounts as accountsInOrder, boxes, type BoxRow, seats } from "./rows";
import { syncIcon, syncMail } from "./sync";
import { restartMail, update } from "./update.server";
import { words } from "./words";

function RailText({ children, on, color }: { children: string; on: boolean; color: string }) {
  if (!children) return null;

  return (
    <text
      style={{
        ...clip,
        flexGrow: 1,
        flexBasis: 0,
        color,
        fontSize: 12,
        lineHeight: 18,
        fontWeight: on ? 700 : 400,
      }}
    >
      {children}
    </text>
  );
}

function Unread({ count, open }: { count: number; open: boolean }) {
  const say = useData(words({}));
  return open && count > 0 ? <Badge>{say.count(count)}</Badge> : null;
}

function RailBox({
  id,
  label,
  icon,
  tone = "off",
  inset = 0,
  unread = 0,
  tail,
  hue,
  off,
  onClick,
}: {
  id: string;
  label: string;
  icon: IconName;
  tone?: "on" | "dim" | "off";
  inset?: number;
  unread?: number;
  tail?: IconName;
  hue?: string;
  off?: boolean;
  onClick: () => void;
}) {
  const look = useData(looks);
  const on = tone === "on";
  const { icon: lit, ...ink } = look.ink[tone];
  const tint = { on: lit, off: hue, dim: hue }[tone] ?? look.text3;

  return (
    <div
      testId={id}
      onClick={off ? undefined : onClick}
      style={{
        ...row,
        height: 26,
        flexShrink: 0,
        gap: 6,
        marginLeft: inset,
        paddingLeft: 6,
        paddingRight: 6,
        borderRadius: look.r.ctl,
        cursor: "pointer",
        userSelect: "none",
        ...look.tint[on ? "on" : "off"],
      }}
    >
      <Icon name={icon} size={13} color={tint} />
      <RailText on={on} color={ink.text}>
        {label}
      </RailText>
      <Unread count={unread} open={label !== ""} />
      {tail ? <Icon name={tail} size={13} color={ink.tail} /> : null}
    </div>
  );
}

function AllInboxes({ accounts, open }: { accounts: readonly Account[]; open: boolean }) {
  const look = useData(looks);
  const go = useRun(showBox);
  const on = useData(place, (p) => p.screen === "mail" && p.box === "all");
  const unread = useData(boxes({}))
    .filter((f) => f.kind === "inbox")
    .reduce((sum, f) => sum + f.unread, 0);

  return (
    <div
      testId="all-inboxes"
      onClick={() => go.run({ input: { box: "all" } })}
      style={{
        ...row,
        height: 26,
        flexShrink: 0,
        gap: 6,
        paddingLeft: 6,
        paddingRight: 6,
        borderRadius: look.r.ctl,
        cursor: "pointer",
        userSelect: "none",
        ...look.tint[on ? "on" : "off"],
      }}
    >
      <div style={{ ...row, flexShrink: 0, paddingRight: 2 }}>
        {accounts.slice(0, open ? 3 : 1).map((a, i) => (
          <div key={a.id} style={{ marginLeft: i ? -9 : 0 }}>
            <AccountFace account={a} size={14} ring={look.pane} />
          </div>
        ))}
      </div>
      <RailText on={on} color={on ? look.fg : look.text2}>
        {open ? "All inboxes" : ""}
      </RailText>
      <Unread count={unread} open={open} />
    </div>
  );
}

function AccountHead({ account, shut }: { account: Account; shut: boolean }) {
  const look = useData(looks);
  const toggle = useRun(ui.toggleAccount);
  const grab = useRun(grabAccount);
  const drag = useRun(dragAccount);
  const drop = useRun(dropAccount);
  const held = useData(carried, (c) => c.id === account.id);
  const at = account.email.indexOf("@");

  return (
    <>
      <div
        testId={`head-${account.id}`}
        onMouseDown={(e) => grab.run({ input: { id: account.id, y: e.y ?? 0 } })}
        onMouseMove={(e) => (held ? drag.run({ input: { y: e.y ?? 0 } }) : undefined)}
        onMouseUp={() =>
          void drop
            .runAsync()
            .then((moved) => (moved ? null : toggle.run({ input: { id: account.id } })))
        }
        style={{
          ...row,
          height: 24,
          flexShrink: 0,
          gap: 6,
          paddingLeft: 4,
          paddingRight: 4,
          borderRadius: look.r.ctl,
          cursor: "pointer",
          userSelect: "none",
          hover: { backgroundColor: look.veil1 },
        }}
      >
        <AccountFace account={account} size={16} />
        <text style={{ ...clip, color: look.fg, fontSize: 12, lineHeight: 18, fontWeight: 700 }}>
          {account.email.slice(0, at)}
        </text>
        <text
          style={{
            ...clip,
            flexGrow: 1,
            flexBasis: 0,
            color: look.text3,
            fontSize: 11,
            lineHeight: 18,
          }}
        >
          {account.email.slice(at)}
        </text>
        {shut ? <Icon name="Chevron" size={10} color={look.text3} /> : null}
      </div>
      {account.error ? (
        <Label color={look.warm} style={{ ...clip, paddingLeft: 26 }}>
          {account.error}
        </Label>
      ) : null}
    </>
  );
}

function FolderPicker({ folders, onDone }: { folders: readonly BoxRow[]; onDone: () => void }) {
  const look = useData(looks);
  const show = useRun(mailApi["folder.show"]);

  return (
    <>
      {folders.map((f) => (
        <RailBox
          key={f.id}
          id={`pick-${f.id}`}
          inset={12}
          label={f.title}
          icon={f.icon}
          hue={f.shown ? look.hue[f.kind] : undefined}
          tone={f.shown ? "off" : "dim"}
          tail={f.shown ? "Eye" : "EyeOff"}
          off={f.kind === "inbox" || show.isPending}
          onClick={() => show.run({ input: { account: f.account, id: f.id, on: !f.shown } })}
        />
      ))}
      <RailBox
        id="folders-done"
        inset={12}
        tone="dim"
        label="Done"
        icon="Sliders"
        onClick={onDone}
      />
    </>
  );
}

function AccountBoxes({ account, open }: { account: Account; open: boolean }) {
  const look = useData(looks);
  const go = useRun(showBox);
  const edit = useRun(ui.editFolders);
  const box = useData(place, (p) => (p.screen === "mail" ? p.box : ""));
  const folders = useData(boxes({})).filter((f) => f.account === account.id);
  const shut = useData(ui.shutAccounts).includes(account.id);
  const editing = useData(ui.foldersEdited) === account.id;
  const held = useData(carried, (c) => c.moved && c.id === account.id);
  const at = useResource(seats);
  const shown = folders.filter((f) => f.shown);
  const hidden = folders.length - shown.length;

  if (!open) {
    const on = box === account.id;
    return (
      <div
        testId={`account-${account.id}`}
        onClick={() => go.run({ input: { box: account.id } })}
        style={{
          ...row,
          width: 26,
          height: 26,
          flexShrink: 0,
          justifyContent: "center",
          borderRadius: look.r.ctl,
          cursor: "pointer",
          backgroundColor: on ? look.veil2 : look.shut,
          hover: { backgroundColor: look.veil1 },
        }}
      >
        <AccountFace account={account} size={16} />
      </div>
    );
  }
  return (
    <div
      ref={(one) => void (one ? at.accounts.set(account.id, one) : at.accounts.delete(account.id))}
      style={{
        ...column,
        flexShrink: 0,
        gap: 1,
        marginTop: 6,
        borderRadius: look.r.ctl,
        backgroundColor: held ? look.veil1 : look.shut,
      }}
    >
      <AccountHead account={account} shut={shut} />
      {shut ? null : editing ? (
        <FolderPicker
          folders={folders}
          onDone={() => edit.run({ input: { account: account.id } })}
        />
      ) : (
        <>
          {shown.map((f) => (
            <RailBox
              key={f.id}
              id={`box-${f.box}`}
              inset={12}
              tone={box === f.box ? "on" : "off"}
              icon={f.icon}
              hue={look.hue[f.kind]}
              label={f.title}
              unread={f.unread}
              onClick={() => go.run({ input: { box: f.box } })}
            />
          ))}
          {hidden > 0 ? (
            <RailBox
              id={`more-${account.id}`}
              inset={12}
              tone="dim"
              icon="Sliders"
              label={`${hidden} more`}
              onClick={() => edit.run({ input: { account: account.id } })}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function SyncState({ open }: { open: boolean }) {
  const look = useData(looks);
  const state = useData(mailBoard.syncing);
  const icon = useData(syncIcon);
  const sync = useRun(syncMail);
  const say = useData(words({}));
  const status = icon.on ? "Syncing" : state.at ? say.when(state.at) : "Waiting to sync";

  return (
    <div
      testId="sync"
      onClick={() => sync.run()}
      style={{
        ...row,
        height: 28,
        gap: 8,
        paddingLeft: 8,
        paddingRight: 8,
        borderRadius: look.r.ctl,
        cursor: "pointer",
        userSelect: "none",
        hover: { backgroundColor: look.veil1 },
      }}
    >
      <svg
        source={icon.source}
        style={{ width: 14, height: 14, flexShrink: 0, color: icon.on ? look.warm : look.text2 }}
      />
      {open ? <Label>{status}</Label> : null}
    </div>
  );
}

function RailHead({ open }: { open: boolean }) {
  const look = useData(looks);
  const toggle = useRun(ui.toggleRail);
  const start = useRun(answerMail);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: open ? "row" : "column",
        alignItems: "center",
        flexShrink: 0,
        paddingLeft: open ? 6 : 0,
        paddingBottom: 4,
      }}
    >
      {open ? (
        <text
          style={{
            flexGrow: 1,
            color: look.warm,
            fontSize: 12,
            lineHeight: 18,
            fontWeight: 700,
            userSelect: "none",
          }}
        >
          Mail
        </text>
      ) : null}
      <IconKey id="compose" icon="Pen" onClick={() => start.run({ input: { mode: "new" } })} />
      <IconKey id="fold" icon="Panel" onClick={() => toggle.run()} />
    </div>
  );
}

function RailFoot({ open }: { open: boolean }) {
  const go = useRun(showScreen);
  const screen = useData(place, (p) => p.screen);
  const next = useData(update);
  const restart = useRun(restartMail);

  return (
    <div style={{ ...column, flexShrink: 0, gap: 2, paddingTop: 8 }}>
      <SyncState open={open} />
      {next.state === "ready" ? (
        <RailBox
          id="restart-mail"
          tone="on"
          icon="Repeat"
          label={open ? `Restart for ${next.version}` : ""}
          onClick={() => restart.run()}
        />
      ) : null}
      <RailBox
        id="calendar"
        tone={screen === "calendar" ? "on" : "off"}
        icon="Calendar"
        label={open ? "Calendar" : ""}
        onClick={() => go.run({ input: { screen: "calendar" } })}
      />
      <RailBox
        id="settings"
        tone={screen === "settings" ? "on" : "off"}
        icon="Gear"
        label={open ? "Settings" : ""}
        onClick={() => go.run({ input: { screen: "settings" } })}
      />
    </div>
  );
}

export function Rail() {
  const look = useData(looks);
  const open = useData(ui.railOpen);
  const width = useData(ui.layout, (l) => l.rail);
  const accounts = useData(accountsInOrder({}));

  return (
    <div
      testId="rail"
      style={{
        ...column,
        width: open ? width : 42,
        flexShrink: 0,
        height: "100%",
        gap: 2,
        paddingTop: 8,
        paddingBottom: 8,
        paddingLeft: 8,
        paddingRight: open ? 6 : 8,
        borderRadius: look.r.xl,
        backgroundColor: look.pane,
        boxShadow: look.inner,
      }}
    >
      <RailHead open={open} />
      <AllInboxes accounts={accounts} open={open} />
      <div
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          gap: 2,
          marginTop: 4,
          paddingTop: 6,
          overflowX: "hidden",
          overflowY: "scroll",
        }}
      >
        {accounts.map((a) => (
          <AccountBoxes key={a.id} account={a} open={open} />
        ))}
      </div>
      <RailFoot open={open} />
    </div>
  );
}
