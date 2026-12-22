/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";

import { type Account, type FolderRow, mailApi, mailBoard } from "@/mail/contract";
import { ui } from "@/ui";

import { clip, column, row, useLook, tint, type Look } from "./look";
import { AccountFace, Badge, Icon, IconKey, type IconName, Label, whenOf } from "./parts";
import { answerMail, place, showBox, showScreen } from "./place";

export const folderNames: Record<FolderRow["kind"], string> = {
  inbox: "Inbox",
  starred: "Starred",
  important: "Important",
  sent: "Sent",
  drafts: "Drafts",
  spam: "Spam",
  trash: "Trash",
  archive: "Archive",
  label: "",
};

export const folderIcons: Record<FolderRow["kind"], IconName> = {
  inbox: "Inbox",
  starred: "Star",
  important: "Flag",
  sent: "Send",
  drafts: "Draft",
  spam: "Spam",
  trash: "Trash",
  archive: "Archive",
  label: "Tag",
};

export const boxOf = (folder: FolderRow) =>
  folder.id === "INBOX" ? folder.account : `${folder.account}~${folder.id}`;

const countOf = (unread: number) => (unread > 99 ? "99+" : String(unread));

export const useAccounts = () => {
  const order = useData(ui.accountOrder);
  return useData(mailBoard.accounts.where({})).toSorted(
    (a, b) => (order.indexOf(a.id) >>> 0) - (order.indexOf(b.id) >>> 0),
  );
};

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
  return open && count > 0 ? <Badge>{countOf(count)}</Badge> : null;
}

const inkOf = (look: Look, on: boolean, dim: boolean) => {
  if (on) return { icon: look.warm, text: look.fg, tail: look.fg };
  if (dim) return { icon: look.text3, text: look.text3, tail: look.text3 };
  return { icon: look.accent, text: look.text2, tail: look.fg };
};

function RailBox({
  id,
  label,
  icon,
  on = false,
  dim = false,
  inset = 0,
  unread = 0,
  tail,
  off,
  onClick,
}: {
  id: string;
  label: string;
  icon: IconName;
  on?: boolean;
  dim?: boolean;
  inset?: number;
  unread?: number;
  tail?: IconName;
  off?: boolean;
  onClick: () => void;
}) {
  const look = useLook();
  const ink = inkOf(look, on, dim);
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
        ...tint(look, on),
      }}
    >
      <Icon name={icon} size={13} color={ink.icon} />
      <RailText on={on} color={ink.text}>
        {label}
      </RailText>
      <Unread count={unread} open={label !== ""} />
      {tail ? <Icon name={tail} size={13} color={ink.tail} /> : null}
    </div>
  );
}

function AllInboxes({ accounts, open }: { accounts: readonly Account[]; open: boolean }) {
  const look = useLook();
  const go = useRun(showBox);
  const on = useData(place, (p) => p.screen === "mail" && p.box === "all");
  const unread = useData(mailBoard.folders.where({}))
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
        ...tint(look, on),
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
  const look = useLook();
  const toggle = useRun(ui.toggleAccount);
  const at = account.email.indexOf("@");
  return (
    <>
      <div
        testId={`head-${account.id}`}
        onClick={() => toggle.run({ input: { id: account.id } })}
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

function FolderPicker({ folders, onDone }: { folders: readonly FolderRow[]; onDone: () => void }) {
  const show = useRun(mailApi["folder.show"]);
  return (
    <>
      {folders.map((f) => (
        <RailBox
          key={f.id}
          id={`pick-${f.id}`}
          inset={12}
          label={folderNames[f.kind] || f.name}
          icon={folderIcons[f.kind]}
          dim={!f.shown}
          tail="Eye"
          off={f.kind === "inbox" || show.isPending}
          onClick={() => show.run({ input: { account: f.account, id: f.id, on: !f.shown } })}
        />
      ))}
      <RailBox id="folders-done" inset={12} dim label="Done" icon="Sliders" onClick={onDone} />
    </>
  );
}

function AccountBoxes({ account, open }: { account: Account; open: boolean }) {
  const look = useLook();
  const go = useRun(showBox);
  const edit = useRun(ui.editFolders);
  const box = useData(place, (p) => (p.screen === "mail" ? p.box : ""));
  const folders = useData(mailBoard.folders.where({})).filter((f) => f.account === account.id);
  const shut = useData(ui.shutAccounts).includes(account.id);
  const editing = useData(ui.foldersEdited) === account.id;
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
    <div style={{ ...column, flexShrink: 0, gap: 1, marginTop: 6 }}>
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
              id={`box-${boxOf(f)}`}
              inset={12}
              on={box === boxOf(f)}
              icon={folderIcons[f.kind]}
              label={folderNames[f.kind] || f.name}
              unread={f.unread}
              onClick={() => go.run({ input: { box: boxOf(f) } })}
            />
          ))}
          {hidden > 0 ? (
            <RailBox
              id={`more-${account.id}`}
              inset={12}
              dim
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
  const look = useLook();
  const state = useData(mailBoard.syncing);
  const sync = useRun(mailApi["mail.sync"]);
  const busy = state.busy || sync.isPending;
  const words = busy ? "Syncing" : state.at ? whenOf(state.at) : "Waiting to sync";

  return (
    <div
      testId="sync"
      onClick={() => sync.run({ input: {} })}
      style={{
        ...row,
        height: 28,
        gap: 8,
        paddingLeft: 6,
        paddingRight: 6,
        borderRadius: look.r.ctl,
        cursor: "pointer",
        userSelect: "none",
        hover: { backgroundColor: look.veil1 },
      }}
    >
      <Icon name="Sync" size={13} color={busy ? look.warm : look.text2} />
      {open ? <Label>{words}</Label> : null}
    </div>
  );
}

export function Rail() {
  const look = useLook();
  const open = useData(ui.railOpen);
  const width = useData(ui.layout, (l) => l.rail);
  const toggle = useRun(ui.toggleRail);
  const start = useRun(answerMail);
  const go = useRun(showScreen);
  const screen = useData(place, (p) => p.screen);
  const accounts = useAccounts();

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
      <AllInboxes accounts={accounts} open={open} />
      <div
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          marginTop: 4,
          overflowX: "hidden",
          overflowY: "scroll",
        }}
      >
        {accounts.map((a) => (
          <AccountBoxes key={a.id} account={a} open={open} />
        ))}
      </div>
      <div style={{ ...column, flexShrink: 0, gap: 2, paddingTop: 8 }}>
        <SyncState open={open} />
        <RailBox
          id="calendar"
          dim
          on={screen === "calendar"}
          icon="Calendar"
          label={open ? "Calendar" : ""}
          onClick={() => go.run({ input: { screen: "calendar" } })}
        />
        <RailBox
          id="settings"
          dim
          on={screen === "settings"}
          icon="Gear"
          label={open ? "Settings" : ""}
          onClick={() => go.run({ input: { screen: "settings" } })}
        />
      </div>
    </div>
  );
}
