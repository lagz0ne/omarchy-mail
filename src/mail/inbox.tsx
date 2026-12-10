import { Outlet, useNavigate, useParams } from "@tanstack/react-router";
import type { PartState } from "@tinkered/core";
import { useData, useRun } from "@tinkered/react";
import { memo, type ReactNode } from "react";

import { ui } from "@/ui";
import { dates } from "@/ui/dates";
import { Go } from "@/ui/go";
import { groups } from "@/ui/group";
import {
  ArchiveIcon,
  CalendarIcon,
  ClipIcon,
  DraftIcon,
  FlagIcon,
  GearIcon,
  InboxIcon,
  PanelIcon,
  PenIcon,
  SendIcon,
  SpamIcon,
  ChevronIcon,
  EyeIcon,
  SlidersIcon,
  StarIcon,
  SyncIcon,
  TagIcon,
  TrashIcon,
  UnreadIcon,
} from "@/ui/icons";
import { Grip } from "@/ui/panes";

import { type Account, type FolderRow, mailApi, mailBoard, type Row } from "./contract";
import { AccountFace, Face } from "./face";
import { dismiss, hopeAct, hopeMark, hopes } from "./hope";
import { type Brief, peek } from "./peek";

export const When = memo(function When({ at }: { at: number }) {
  const formats = useData(dates);
  const day = new Date(at);
  const format =
    day.toDateString() === formats.today
      ? formats.time
      : day.getFullYear() === formats.thisYear
        ? formats.day
        : formats.year;
  return <time dateTime={day.toISOString()}>{format.format(day)}</time>;
});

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

const folderIcons: Record<FolderRow["kind"], () => ReactNode> = {
  inbox: InboxIcon,
  starred: StarIcon,
  important: FlagIcon,
  sent: SendIcon,
  drafts: DraftIcon,
  spam: SpamIcon,
  trash: TrashIcon,
  archive: ArchiveIcon,
  label: TagIcon,
};

export function Dest({ mark, alias }: { mark: Account | undefined; alias: string }) {
  if (!mark) return null;
  const what = alias ? `Sent to ${alias}, an alias of ${mark.email}` : `In ${mark.email}`;

  return (
    <span className={alias ? "dest alias" : "dest"} title={what} data-hue={mark.hue} data-ui="dest">
      <AccountFace account={mark} size="xs" />
      {alias && <span className="alias-name">{alias.slice(0, alias.indexOf("@"))}</span>}
    </span>
  );
}

export function FolderIcon({ kind }: { kind: FolderRow["kind"] }) {
  const Glyph = folderIcons[kind];
  return <Glyph />;
}

function SyncState({ open }: { open: boolean }) {
  const state = useData(mailBoard.syncing);
  const sync = useRun(mailApi["mail.sync"]);
  const busy = state.busy || sync.isPending;
  const words = busy ? "Syncing" : state.at ? "Synced" : "Waiting to sync";

  return (
    <button
      type="button"
      className="sync"
      title={`${words} · click to sync now`}
      aria-label="Sync now"
      aria-live="polite"
      data-ui="sync"
      disabled={sync.isPending}
      onClick={() => sync.run({ input: {} })}
    >
      <SyncIcon busy={busy} />
      {open && (
        <small className="label">{busy || !state.at ? words : <When at={state.at} />}</small>
      )}
    </button>
  );
}

function Compose({ first }: { first: Account | undefined }) {
  const start = useRun(ui.startDraft);
  const account = first ? first.id : "";

  return (
    <button
      type="button"
      className="icon-key compose"
      title="New mail (c)"
      aria-label="New mail"
      data-act="compose"
      data-ui="compose"
      onClick={() =>
        start.run({
          input: { mode: "new", account, reply: "", to: "", cc: "", subject: "" },
        })
      }
    >
      <PenIcon />
    </button>
  );
}

export function Rail() {
  const open = useData(ui.railOpen);
  const toggle = useRun(ui.toggleRail);
  const order = useData(ui.accountOrder);
  const list = useData(mailBoard.accounts.where({})).toSorted(
    (a, b) => (order.indexOf(a.id) >>> 0) - (order.indexOf(b.id) >>> 0),
  );
  const label = open ? "Collapse sidebar (Ctrl+\\)" : "Expand sidebar (Ctrl+\\)";
  const unread = useData(mailBoard.folders.where({}))
    .filter((f) => f.kind === "inbox")
    .reduce((sum, f) => sum + f.unread, 0);

  return (
    <nav className={open ? "rail" : "rail shut"} aria-label="Boxes" data-ui="rail">
      <div className="rail-top" data-ui="rail-top">
        {open && <small className="label">Mail</small>}
        <Compose first={list[0]} />
        <button
          type="button"
          className="icon-key"
          title={label}
          aria-label={label}
          data-ui="fold"
          onClick={() => toggle.run()}
        >
          <PanelIcon open={open} />
        </button>
      </div>
      <Go
        to={["box", "all"]}
        className="box all"
        title="All inboxes"
        data={{ "data-mailbox": "", "data-kind": "all", "data-ui": "all-inboxes" }}
      >
        <span className="stack" aria-hidden="true">
          {list.slice(0, 3).map((a) => (
            <AccountFace key={a.id} account={a} size="xs" />
          ))}
        </span>
        {open && <span className="name">All inboxes</span>}
        {open && <Count unread={unread} />}
      </Go>
      <div className="rail-boxes" data-ui="accounts">
        {list.map((account) => (
          <AccountBoxes key={account.id} account={account} open={open} />
        ))}
      </div>
      <Grip pane="rail" />
      <div className="rail-foot" data-ui="rail-foot">
        <SyncState open={open} />
        <Go to={["calendar"]} className="box" title="Calendar" data={{ "data-ui": "calendar" }}>
          <CalendarIcon />
          {open && <span className="name">Calendar</span>}
        </Go>
        <Go to={["settings"]} className="box" title="Settings" data={{ "data-ui": "settings" }}>
          <GearIcon />
          {open && <span className="name">Settings</span>}
        </Go>
      </div>
    </nav>
  );
}

export function Count({ unread, total }: { unread: number; total?: number }) {
  if (unread <= 0) return null;
  const what = total === undefined ? `${unread} unread` : `${unread} unread of ${total}`;

  return (
    <span className="unread-count" title={what} data-ui="unread">
      {unread > 99 ? "99+" : unread}
    </span>
  );
}

function AccountBoxes({ account, open }: { account: Account; open: boolean }) {
  const folders = useData(mailBoard.folders.where({})).filter((f) => f.account === account.id);
  const shut = useData(ui.shutAccounts).includes(account.id);
  const editing = useData(ui.foldersEdited) === account.id;
  const all: readonly FolderRow[] = folders.length
    ? folders
    : [
        {
          account: account.id,
          id: "INBOX",
          name: "Inbox",
          kind: "inbox",
          unread: 0,
          total: 0,
          shown: true,
        },
      ];
  const shown = all.filter((f) => f.shown);

  if (!open) {
    return (
      <Go
        to={["box", account.id]}
        className="box avatar"
        data={{
          "data-mailbox": "",
          "data-hue": String(account.hue),
          "data-order": account.id,
          "data-order-grip": account.id,
          "data-ui": "account",
          "data-key": account.id,
        }}
        title={account.error ? `${account.email} · ${account.error}` : account.email}
      >
        <AccountFace account={account} size="sm" />
        {account.error && <i className="badge warn" />}
      </Go>
    );
  }

  return (
    <section
      className={shut ? "account shut" : "account"}
      aria-label={account.email}
      data-hue={account.hue}
      data-order={account.id}
      data-ui="account"
      data-key={account.id}
    >
      <AccountHead account={account} shut={shut} />
      <div className="folders" inert={shut} data-ui="folders">
        <div className="folders-in">
          {editing ? (
            <FolderPicker account={account} folders={all} />
          ) : (
            <AccountFolders account={account} folders={shown} hidden={all.length - shown.length} />
          )}
        </div>
      </div>
    </section>
  );
}

function AccountHead({ account, shut }: { account: Account; shut: boolean }) {
  const toggle = useRun(ui.toggleAccount);
  const what = shut ? `Show ${account.email} folders` : `Hide ${account.email} folders`;
  const at = account.email.indexOf("@");

  return (
    <>
      <button
        type="button"
        className="account-head"
        title={`${what} · drag to reorder`}
        aria-label={what}
        aria-expanded={!shut}
        data-order-grip={account.id}
        data-ui="account-head"
        onClick={() => toggle.run({ input: { id: account.id } })}
      >
        <AccountFace account={account} size="sm" />
        <span className="who">
          <b>{account.email.slice(0, at)}</b>
          <small>{account.email.slice(at)}</small>
        </span>
        <ChevronIcon open={!shut} />
      </button>
      {account.error && (
        <small
          className="label warn"
          title={`Last sync failed: ${account.error}`}
          data-ui="sync-error"
        >
          {account.error}
        </small>
      )}
    </>
  );
}

function AccountFolders({
  account,
  folders,
  hidden,
}: {
  account: Account;
  folders: readonly FolderRow[];
  hidden: number;
}) {
  const edit = useRun(ui.editFolders);

  return (
    <>
      {folders.map((folder) => (
        <Go
          key={folder.id}
          to={["box", folder.id === "INBOX" ? account.id : `${account.id}~${folder.id}`]}
          className="box"
          title={`${folderNames[folder.kind] || folder.name} · ${account.email}`}
          data={{
            "data-mailbox": "",
            "data-kind": folder.kind,
            "data-ui": "folder",
            "data-key": folder.id,
          }}
        >
          <FolderIcon kind={folder.kind} />
          <span className="name">{folderNames[folder.kind] || folder.name}</span>
          <Count unread={folder.unread} total={folder.total} />
        </Go>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          className="box more"
          title={`Choose which ${account.email} folders show here`}
          data-ui="choose-folders"
          onClick={() => edit.run({ input: { account: account.id } })}
        >
          <SlidersIcon />
          <span className="name">{hidden} more</span>
        </button>
      )}
    </>
  );
}

export function FolderSwitch({ folder }: { folder: FolderRow }) {
  const show = useRun(mailApi["folder.show"]);
  const on = folder.shown;
  const fixed = folder.kind === "inbox";
  const name = folderNames[folder.kind] || folder.name;

  return (
    <button
      type="button"
      className={on ? "box pick on" : "box pick"}
      role="switch"
      aria-checked={on}
      disabled={fixed || show.isPending}
      title={fixed ? "The inbox always shows" : on ? `Hide ${name}` : `Show ${name}`}
      data-kind={folder.kind}
      data-ui="folder-switch"
      data-key={folder.id}
      onClick={() => show.run({ input: { account: folder.account, id: folder.id, on: !on } })}
    >
      <FolderIcon kind={folder.kind} />
      <span className="name">{name}</span>
      <EyeIcon on={on} />
    </button>
  );
}

function FolderPicker({ account, folders }: { account: Account; folders: readonly FolderRow[] }) {
  const edit = useRun(ui.editFolders);

  return (
    <div className="picker-list" role="group" aria-label="Folders to show" data-ui="folder-picker">
      {folders.map((folder) => (
        <FolderSwitch key={folder.id} folder={folder} />
      ))}
      <button
        type="button"
        className="box more"
        data-ui="done"
        onClick={() => edit.run({ input: { account: account.id } })}
      >
        <SlidersIcon />
        <span className="name">Done</span>
      </button>
    </div>
  );
}

function FolderName({ account, id, fallback }: { account: string; id: string; fallback: string }) {
  const folder = useData(mailBoard.folders.where({})).find(
    (f) => f.account === account && f.id === id,
  );
  if (!folder || folder.kind === "inbox") return <>{fallback}</>;

  return <>{folderNames[folder.kind] || folder.name}</>;
}

function BoxTitle({ box, count }: { box: string; count: number }) {
  const accounts = useData(mailBoard.accounts.where({}));
  const folders = useData(mailBoard.folders.where({}));
  const [accountId = "", folderId = "INBOX"] = box.split("~");
  const own = accounts.find((a) => a.id === accountId);
  const unread = folders
    .filter((f) => (own ? f.account === own.id && f.id === folderId : f.kind === "inbox"))
    .reduce((sum, f) => sum + f.unread, 0);

  if (box.startsWith("search:")) {
    return (
      <>
        <small className="label">Search · {count} found</small>
        <h1>{box.slice(7)}</h1>
      </>
    );
  }
  return (
    <>
      <small className="label">
        {own ? own.email : "All inboxes"} · {unread.toLocaleString()} unread
      </small>
      <h1>
        <FolderName account={accountId} id={folderId} fallback={own ? own.name : "Inbox"} />
      </h1>
    </>
  );
}

function BoxHead({ box, count }: { box: string; count: number }) {
  return (
    <header className="list-head" data-ui="list-head">
      <BoxTitle box={box} count={count} />
      {box.startsWith("search:") && <Servers q={box.slice(7)} />}
    </header>
  );
}

function Servers({ q }: { q: string }) {
  const states = useData(
    mailBoard.searches.where({ q: q.trim().replace(/\s+/g, " ").toLowerCase() }),
  );
  const accounts = useData(mailBoard.accounts.where({}));
  if (states.length === 0) return null;

  return (
    <ul className="servers" aria-label="Searching the mail servers" data-ui="servers">
      {states.map((s) => {
        const account = accounts.find((a) => a.id === s.account);
        if (!account) return null;
        const words = {
          searching: "searching…",
          failed: "could not search",
          done: s.found === 1 ? "1 found" : `${s.found} found`,
        }[s.state];
        return (
          <li
            key={s.account}
            className={`server ${s.state}`}
            title={`${account.email}: ${words}`}
            data-ui="server"
            data-key={s.account}
          >
            {s.state === "searching" ? (
              <SyncIcon busy />
            ) : (
              <AccountFace account={account} size="xs" />
            )}
            <small>{words}</small>
          </li>
        );
      })}
    </ul>
  );
}

function Empty({ searching }: { searching: string }) {
  const states = useData(
    mailBoard.searches.where({ q: searching.trim().replace(/\s+/g, " ").toLowerCase() }),
  );
  if (searching) {
    const waiting = states.some((s) => s.state === "searching");
    return (
      <p className="quiet" data-ui="empty">
        {waiting
          ? "Nothing kept here has these words. Asking the mail servers…"
          : "No mail has these words."}
      </p>
    );
  }

  return (
    <p className="quiet" data-ui="empty">
      Nothing here.{" "}
      <Go to={["settings", "accounts"]} className="inline" data={{ "data-ui": "add-account" }}>
        Add an account
      </Go>
      .
    </p>
  );
}

function BoxState({
  state,
  empty,
  searching,
}: {
  state: PartState | undefined;
  empty: boolean;
  searching: string;
}) {
  switch (state?.status) {
    case undefined:
    case "pending":
      return (
        <p className="quiet" data-ui="loading">
          Loading.
        </p>
      );
    case "fault":
      return (
        <p className="quiet" data-ui="fault">
          Could not load: {state.fault.fault}.
        </p>
      );
    case "ready":
      return empty ? <Empty searching={searching} /> : null;
  }
}

export function Box({ box }: { box: string }) {
  const part = mailBoard.messages.where({ box }, { order: "-date" });
  const list = useData(part);
  const state = useData(mailBoard.status(part));
  const accounts = useData(mailBoard.accounts.where({}));
  const mixed = box === "all" || box.startsWith("search:");
  const formats = useData(dates);
  const by = useData(ui.grouping);
  const stack = useData(ui.stacked);
  const { arrange, gather } = useData(groups);
  const threads = Map.groupBy(list, (m) => `${m.account}|${m.thread}`);
  const flat = stack ? [...threads.values()].flatMap((t) => t.slice(0, 1)) : list;
  const items = arrange(
    flat,
    (box.startsWith("search:") ? [] : by).map((level) =>
      level === "sender"
        ? (m: Row) => ({ key: m.fromAddr.toLowerCase(), label: m.fromName || m.fromAddr })
        : (m: Row) => {
            const label = formats.group(m.date, level);
            return { key: label, label };
          },
    ),
  );

  const under = gather(items, (row) =>
    stack ? (threads.get(`${row.account}|${row.thread}`) ?? []) : [row],
  );

  return (
    <>
      <section className="list" aria-label="Messages" data-ui="list">
        <Grip pane="list" />
        <BoxHead box={box} count={list.length} />
        <div className="list-card" key={box} data-ui="list-card">
          <BoxState
            state={state}
            empty={list.length === 0}
            searching={box.startsWith("search:") ? box.slice(7) : ""}
          />
          <ol className="rows" data-ui="rows" data-box={box}>
            {items.map((item) =>
              item.kind === "head" ? (
                <GroupHead
                  key={`g:${item.key}`}
                  at={item.key}
                  label={item.label}
                  depth={item.depth}
                  box={box}
                  rows={under.get(item.key) ?? []}
                />
              ) : (
                <MessageRow
                  key={item.row.id}
                  row={item.row}
                  more={stack ? (threads.get(`${item.row.account}|${item.row.thread}`) ?? []) : []}
                  mark={
                    mixed || item.row.alias
                      ? accounts.find((a) => a.id === item.row.account)
                      : undefined
                  }
                />
              ),
            )}
            {list.length > 0 && <ListEnd box={box} shown={list.length} />}
          </ol>
        </div>
        <Peek />
        <Notice />
      </section>
      <Outlet />
    </>
  );
}

function ListEnd({ box, shown }: { box: string; shown: number }) {
  const [page] = useData(mailBoard.pages.where({ box }));
  const more = useRun(mailApi["mail.more"]);
  if (!page) return null;
  const state = page.state === "end" && shown >= page.depth ? "idle" : page.state;

  return (
    <li className={`list-end ${state}`} data-ui="list-end">
      {state === "fetching" && (
        <>
          <SyncIcon busy />
          <small>Loading older mail…</small>
        </>
      )}
      {state === "end" && <small>No older mail</small>}
      {state === "idle" && (
        <button
          type="button"
          className="key"
          data-ui="load-more"
          disabled={more.isPending}
          onClick={() => more.run({ input: { box } })}
        >
          Load more
        </button>
      )}
    </li>
  );
}

function GroupHead({
  at,
  label,
  depth,
  box,
  rows,
}: {
  at: string;
  label: string;
  depth: number;
  box: string;
  rows: readonly Row[];
}) {
  const away = useData(hopes, (h) => h.away);
  const unread = useData(hopes, (h) =>
    rows.some((r) => !away[r.id] && (h.unread[r.id] ?? r.unread)),
  );
  const ids = rows.map((r) => r.id).filter((id) => !away[id]);
  const leaving = rows.length > 0 && ids.length === 0;
  const kind = depth === 0 ? "group" : "group sub";

  return (
    <li
      className={leaving ? `${kind} leaving` : kind}
      inert={leaving}
      data-ui={depth === 0 ? "group" : "subgroup"}
      data-key={at}
    >
      <span className="group-label">{label}</span>
      {ids.length > 0 && <GroupTools at={at} label={label} box={box} ids={ids} unread={unread} />}
    </li>
  );
}

function GroupTools({
  at,
  label,
  box,
  ids,
  unread,
}: {
  at: string;
  label: string;
  box: string;
  ids: string[];
  unread: boolean;
}) {
  const armed = useData(ui.armed) === at;
  const arm = useRun(ui.arm);
  const many = `${ids.length} ${ids.length === 1 ? "mail" : "mails"}`;

  return (
    <span
      className={armed ? "group-tools armed" : "group-tools"}
      role="toolbar"
      aria-label={`Actions for ${label}`}
      data-ui="tools"
      onPointerLeave={() => armed && arm.run({ input: { key: "" } })}
    >
      <MarkAll ids={ids} unread={unread} many={many} />
      <ActAll ids={ids} box={box} action="archive" title={`Archive ${many}`}>
        <ArchiveIcon />
      </ActAll>
      {armed ? (
        <ActAll ids={ids} box={box} action="trash" title={`Click again to trash ${many}`}>
          <TrashIcon />
          <small>Trash {many}?</small>
        </ActAll>
      ) : (
        <button
          type="button"
          className="icon-key"
          title={`Trash ${many}`}
          aria-label="Trash all"
          data-ui="trash-all"
          onClick={() => arm.run({ input: { key: at } })}
        >
          <TrashIcon />
        </button>
      )}
    </span>
  );
}

function MarkAll({ ids, unread, many }: { ids: string[]; unread: boolean; many: string }) {
  const markAll = useRun(hopeMark);

  return (
    <button
      type="button"
      className="icon-key"
      title={unread ? `Mark ${many} read` : `Mark ${many} unread`}
      aria-label={unread ? "Mark all read" : "Mark all unread"}
      data-ui={unread ? "read-all" : "unread-all"}
      onClick={() => markAll.run({ input: { ids, unread: !unread } })}
    >
      <UnreadIcon />
    </button>
  );
}

function ActAll({
  ids,
  box,
  action,
  title,
  children,
}: {
  ids: string[];
  box: string;
  action: "archive" | "trash";
  title: string;
  children: ReactNode;
}) {
  const actAll = useRun(hopeAct);
  const navigate = useNavigate();
  const { id: shown = "" } = useParams({ strict: false });
  const leaves = ids.includes(shown);

  return (
    <button
      type="button"
      className={action === "trash" ? "icon-key warm" : "icon-key"}
      title={title}
      aria-label={title}
      data-ui={`${action}-all`}
      onClick={() => {
        actAll.run({ input: { ids, box, action } });
        if (leaves) void navigate({ to: "/box/$box", params: { box } });
      }}
    >
      {children}
    </button>
  );
}

export function Notice() {
  const notice = useData(hopes, (h) => h.notice);
  const close = useRun(dismiss);
  if (!notice.text) return null;

  return (
    <p key={notice.n} className="toast" role="status" data-ui="toast">
      <span>{notice.text}</span>
      <button type="button" className="link" data-ui="dismiss" onClick={() => close.run()}>
        OK
      </button>
    </p>
  );
}

function Peek() {
  const seen = useData(peek);
  const brief = seen.brief;
  if (!seen.id || !brief) return null;
  const sender = brief.from.name || brief.from.address;

  return (
    <aside
      key={seen.id}
      className="peek"
      aria-hidden="true"
      data-ui="peek"
      style={{ top: Math.max(8, Math.min(seen.top - 8, innerHeight - 260)), left: seen.left }}
    >
      <header>
        <Face address={brief.from.address} name={sender} size="md" />
        <span className="peek-who">
          <b>{sender}</b>
          <small>{brief.from.address}</small>
        </span>
      </header>
      <h3>{brief.subject || "(no subject)"}</h3>
      <PeekPage brief={brief} />
      {brief.files > 0 && (
        <small className="label">
          <ClipIcon /> {brief.files} {brief.files === 1 ? "attachment" : "attachments"}
        </small>
      )}
    </aside>
  );
}

function PeekPage({ brief }: { brief: Brief }) {
  if (!brief.srcdoc) return <p>{brief.text || "No text in this mail."}</p>;

  return (
    <div className="peek-page" data-ui="page">
      <iframe
        title={brief.subject}
        sandbox=""
        referrerPolicy="no-referrer"
        tabIndex={-1}
        srcDoc={brief.srcdoc}
      />
    </div>
  );
}

function From({ row, count }: { row: Row; count: number }) {
  const starred = useData(hopes, (h) => h.starred[row.id] ?? row.starred);

  return (
    <span className="from">
      {row.fromName || row.fromAddr}
      {count > 1 && (
        <span className="count" title={`${count} mails in this conversation`}>
          {count}
        </span>
      )}
      {starred && (
        <span className="star" title="Starred">
          <StarIcon />
        </span>
      )}
    </span>
  );
}

const MessageRow = memo(function MessageRow({
  row,
  mark,
  more,
}: {
  row: Row;
  mark: Account | undefined;
  more: readonly Row[];
}) {
  const all = more.length > 0 ? more : [row];
  const leaving = useData(hopes, (h) => all.every((m) => h.away[m.id]));
  const unread = useData(hopes, (h) => all.some((m) => h.unread[m.id] ?? m.unread));

  return (
    <li className={leaving ? "leaving" : undefined} inert={leaving} data-ui="row" data-key={row.id}>
      <Go
        to={["box", row.box, row.id]}
        also={more.filter((m) => m.id !== row.id).map((m) => ["box", row.box, m.id])}
        className={unread ? "row unread" : "row"}
        data={{ "data-id": row.id, "data-ui": "open" }}
      >
        <From row={row} count={more.length} />
        <small className="date">
          <When at={row.date} />
        </small>
        <span className="subject">
          {row.attach && <ClipIcon />}
          {row.subject || "(no subject)"}
        </span>
        <Dest mark={mark} alias={row.alias} />
        <span className="snippet">{row.snippet}</span>
      </Go>
    </li>
  );
});

export function Idle() {
  return (
    <section className="reader idle" aria-label="Message" data-ui="reader">
      <small className="label">No message</small>
      <p className="quiet">Pick one from the list.</p>
    </section>
  );
}
