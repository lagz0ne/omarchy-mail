import { type PublicInstance, useGpuixRequired } from "@gpuix/react";
import { useController, useData, useRun } from "@tinkered/react";
import { memo, useEffect, useRef, useState } from "react";

import { type Account, mailApi, mailBoard, type Row } from "@/mail/contract";
import { dismiss, hopeAct, hopeMark, hopes } from "@/mail/hope";
import { ui } from "@/ui";
import { dates } from "@/ui/dates";
import { groups } from "@/ui/group";

import { clip, column, row as across, useLook } from "./look";
import { AccountFace, Icon, IconKey, Key, Label, TextLink, whenOf } from "./parts";
import { openMail, order, place, showBox } from "./place";
import { folderNames } from "./rail";

function BoxHead({ box, count }: { box: string; count: number }) {
  const look = useLook();
  const accounts = useData(mailBoard.accounts.where({}));
  const folders = useData(mailBoard.folders.where({}));
  const [accountId = "", folderId = "INBOX"] = box.split("~");
  const own = accounts.find((a) => a.id === accountId);
  const folder = folders.find((f) => f.account === accountId && f.id === folderId);
  const unread = folders
    .filter((f) => (own ? f.account === own.id && f.id === folderId : f.kind === "inbox"))
    .reduce((sum, f) => sum + f.unread, 0);
  const query = box.startsWith("search:") ? box.slice(7) : "";
  const inbox = own ? own.name : "Inbox";
  const title =
    query || (folder && folder.kind !== "inbox" ? folderNames[folder.kind] || folder.name : inbox);
  const above = query
    ? `Search · ${count} found`
    : `${own ? own.email : "All inboxes"} · ${unread.toLocaleString()} unread`;

  return (
    <div
      style={{ ...column, flexShrink: 0, gap: 2, paddingTop: 15, paddingLeft: 4, paddingRight: 8 }}
    >
      <Label style={clip}>{above}</Label>
      <text style={{ ...clip, color: look.fg, fontSize: 22, lineHeight: 26, fontWeight: 700 }}>
        {title}
      </text>
      {query ? <Servers q={query} /> : null}
    </div>
  );
}

const plainQuery = (q: string) => q.trim().replace(/\s+/g, " ").toLowerCase();

function Servers({ q }: { q: string }) {
  const states = useData(mailBoard.searches.where({ q: plainQuery(q) }));
  const accounts = useData(mailBoard.accounts.where({}));
  return (
    <div style={{ ...across, gap: 12, paddingTop: 4 }}>
      {states.map((s) => {
        const account = accounts.find((a) => a.id === s.account);
        const words = {
          searching: "searching…",
          failed: "could not search",
          done: `${s.found} found`,
        };
        return account ? (
          <div key={s.account} style={{ ...across, gap: 5 }}>
            <AccountFace account={account} size={14} />
            <Label>{words[s.state]}</Label>
          </div>
        ) : null;
      })}
    </div>
  );
}

function GroupHead({
  at,
  label,
  depth,
  first,
  rows,
  box,
}: {
  at: string;
  label: string;
  depth: number;
  first: boolean;
  rows: readonly Row[];
  box: string;
}) {
  const look = useLook();
  const away = useData(hopes, (h) => h.away);
  const unread = useData(hopes, (h) =>
    rows.some((r) => !away[r.id] && (h.unread[r.id] ?? r.unread)),
  );
  const armed = useData(ui.armed) === at;
  const arm = useRun(ui.arm);
  const mark = useRun(hopeMark);
  const act = useRun(hopeAct);
  const show = useRun(showBox);
  const openId = useData(place, (p) => p.id);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => arm.run({ input: { key: "" } }), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  const ids = rows.map((r) => r.id).filter((id) => !away[id]);
  if (rows.length > 0 && ids.length === 0) return null;

  const many = `${ids.length} ${ids.length === 1 ? "mail" : "mails"}`;
  const all = (action: "archive" | "trash") => {
    act.run({ input: { ids, box, action } });
    if (ids.includes(openId)) show.run({ input: { box } });
  };
  return (
    <div
      testId={`group-${label}`}
      onMouseEnter={() => setNear(true)}
      onMouseLeave={() => setNear(false)}
      style={{
        ...across,
        width: "100%",
        gap: 2,
        height: 30,
        marginTop: first ? 0 : depth === 0 ? 8 : 0,
        paddingLeft: 12 + depth * 8,
        paddingRight: 6,
        userSelect: "none",
      }}
    >
      <Label
        color={depth === 0 ? look.text3 : look.text2}
        style={{ ...clip, flexGrow: 1, fontWeight: 700 }}
      >
        {label}
      </Label>
      {ids.length > 0 ? (
        <div style={{ ...across, gap: 2, opacity: armed || near ? 1 : 0 }}>
          <IconKey
            id={`read-all-${label}`}
            size={22}
            icon="Unread"
            onClick={() => mark.run({ input: { ids, unread: !unread } })}
          />
          <IconKey
            id={`archive-all-${label}`}
            size={22}
            icon="Archive"
            onClick={() => all("archive")}
          />
          {armed ? (
            <Key id={`trash-sure-${label}`} on icon="Trash" onClick={() => all("trash")}>
              {`Trash ${many}?`}
            </Key>
          ) : (
            <IconKey
              id={`trash-all-${label}`}
              size={22}
              icon="Trash"
              onClick={() => arm.run({ input: { key: at } })}
            />
          )}
        </div>
      ) : null}
    </div>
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
  const look = useLook();
  const open = useRun(openMail);
  const all = more.length > 0 ? more : [row];
  const on = useData(place, (p) => all.some((m) => m.id === p.id));
  const leaving = useData(hopes, (h) => all.every((m) => h.away[m.id]));
  const unread = useData(hopes, (h) => all.some((m) => h.unread[m.id] ?? m.unread));
  const starred = useData(hopes, (h) => h.starred[row.id] ?? row.starred);
  if (leaving) return null;

  const ink = unread ? look.fg : look.text2;
  const weight = unread ? 700 : 400;
  const words = { color: ink, fontSize: 13, lineHeight: 19.5, fontWeight: weight };
  const alias = row.alias.slice(0, row.alias.indexOf("@"));
  return (
    <div style={{ width: "100%", paddingTop: 2 }}>
      <div
        testId={`row-${row.id}`}
        onClick={() => open.run({ input: { id: row.id } })}
        style={{
          ...column,
          position: "relative",
          width: "100%",
          paddingTop: 8,
          paddingBottom: 9,
          paddingLeft: 13,
          paddingRight: 13,
          borderRadius: look.r.lg,
          cursor: "pointer",
          userSelect: "none",
          backgroundColor: on ? look.veil2 : look.shut,
          hover: { backgroundColor: on ? look.veil2 : look.veil1 },
        }}
      >
        {on ? (
          <div
            style={{
              position: "absolute",
              left: 5,
              top: 13,
              bottom: 13,
              width: 3,
              borderRadius: 2,
              backgroundColor: look.warm,
            }}
          />
        ) : null}
        <div style={{ ...across, width: "100%", gap: 6 }}>
          <text style={{ ...clip, ...words }}>{row.fromName || row.fromAddr}</text>
          {more.length > 1 ? (
            <div
              style={{
                ...across,
                flexShrink: 0,
                height: 14,
                paddingLeft: 5,
                paddingRight: 5,
                borderRadius: 4,
                backgroundColor: look.veil2,
              }}
            >
              <text style={{ color: look.text2, fontSize: 10, lineHeight: 14, fontWeight: 700 }}>
                {String(more.length)}
              </text>
            </div>
          ) : null}
          {starred ? <Icon name="Star" size={12} color={look.warm} /> : null}
          <div style={{ flexGrow: 1 }} />
          <text
            style={{
              flexShrink: 0,
              paddingLeft: 6,
              color: unread ? look.warm : look.text3,
              fontSize: 11,
              lineHeight: 16.5,
              fontWeight: weight,
            }}
          >
            {whenOf(row.date)}
          </text>
        </div>
        <div style={{ ...across, width: "100%", gap: 6 }}>
          {row.attach ? <Icon name="Clip" size={12} color={look.text3} /> : null}
          <text style={{ ...clip, ...words, flexGrow: 1, flexBasis: 0 }}>
            {row.subject || "(no subject)"}
          </text>
          {mark ? (
            <div
              style={{
                ...across,
                flexShrink: 0,
                gap: 5,
                paddingRight: alias ? 6 : 0,
                borderRadius: 4,
                backgroundColor: alias ? look.veil1 : look.shut,
              }}
            >
              <AccountFace account={mark} size={14} />
              {alias ? <Label>{alias}</Label> : null}
            </div>
          ) : null}
        </div>
        {row.snippet ? (
          <text style={{ ...clip, color: look.text3, fontSize: 12, lineHeight: 18 }}>
            {row.snippet}
          </text>
        ) : null}
      </div>
    </div>
  );
});

function ListEnd({ box, count }: { box: string; count: number }) {
  const [page] = useData(mailBoard.pages.where({ box }));
  const more = useRun(mailApi["mail.more"]);
  if (!page) return null;
  const state = page.state === "end" && count >= page.depth ? "idle" : page.state;
  return (
    <div style={{ ...across, width: "100%", height: 52, justifyContent: "center" }}>
      {state === "fetching" ? <Label>Loading older mail…</Label> : null}
      {state === "end" ? <Label>No older mail</Label> : null}
      {state === "idle" ? (
        <Key id="load-more" off={more.isPending} onClick={() => more.run({ input: { box } })}>
          Load more
        </Key>
      ) : null}
    </div>
  );
}

function Quiet({ children }: { children: string }) {
  const look = useLook();
  return (
    <text style={{ color: look.text3, fontSize: 13, lineHeight: 20, padding: 18 }}>{children}</text>
  );
}

function BoxState({ box, count }: { box: string; count: number }) {
  const state = useData(mailBoard.status(mailBoard.messages.where({ box }, { order: "-date" })));
  const states = useData(mailBoard.searches.where({ q: plainQuery(box.slice(7)) }));
  if (count > 0) return null;
  if (!state || state.status === "pending") return <Quiet>Loading.</Quiet>;
  if (state.status === "fault") return <Quiet>{`Could not load: ${state.fault.fault}.`}</Quiet>;
  if (!box.startsWith("search:")) return <Quiet>Nothing here.</Quiet>;

  return states.some((s) => s.state === "searching") ? (
    <Quiet>Nothing kept here has these words. Asking the mail servers…</Quiet>
  ) : (
    <Quiet>No mail has these words.</Quiet>
  );
}

export function Notice() {
  const look = useLook();
  const notice = useData(hopes, (h) => h.notice);
  const close = useRun(dismiss);
  if (!notice.text) return null;
  return (
    <anchored fill="window" occlude={false} style={{ backgroundColor: "transparent" }}>
      <div
        style={{
          ...across,
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 22,
          justifyContent: "center",
          pointerEvents: "none",
        }}
      >
        <div
          testId="toast"
          style={{
            ...across,
            gap: 8,
            padding: 10,
            borderRadius: look.r.lg,
            backgroundColor: look.raised,
            boxShadow: look.float,
          }}
        >
          <div style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: look.warm }} />
          <text style={{ color: look.fg, fontSize: 12, lineHeight: 18 }}>{notice.text}</text>
          <TextLink id="dismiss" onClick={() => close.run()}>
            OK
          </TextLink>
        </div>
      </div>
    </anchored>
  );
}

export function Box({ box }: { box: string }) {
  const look = useLook();
  const renderer = useGpuixRequired();
  const rowsRef = useRef<PublicInstance | null>(null);
  const openRef = useRef<PublicInstance | null>(null);
  const paneRef = useRef<PublicInstance | null>(null);
  const width = useData(ui.layout, (l) => l.list);
  const list = useData(mailBoard.messages.where({ box }, { order: "-date" }));
  const accounts = useData(mailBoard.accounts.where({}));
  const formats = useData(dates);
  const by = useData(ui.grouping);
  const stack = useData(ui.stacked);
  const { arrange, gather } = useData(groups);
  const away = useData(hopes, (h) => h.away);
  const kept = useController(order);
  const openId = useData(place, (p) => p.id);
  const searching = box.startsWith("search:");
  const mixed = box === "all" || searching;
  const threads = Map.groupBy(list, (m) => `${m.account}|${m.thread}`);
  const threadOf = (m: Row) => threads.get(`${m.account}|${m.thread}`) ?? [];
  const flat = stack ? [...threads.values()].flatMap((t) => t.slice(0, 1)) : list;
  const items = arrange(
    flat,
    (searching ? [] : by).map((level) =>
      level === "sender"
        ? (m: Row) => ({ key: m.fromAddr.toLowerCase(), label: m.fromName || m.fromAddr })
        : (m: Row) => {
            const label = formats.group(m.date, level);
            return { key: label, label };
          },
    ),
  );
  const under = gather(items, (m) => (stack ? threadOf(m) : [m]));
  const ids = items.flatMap((i) => (i.kind === "row" && !away[i.row.id] ? [i.row.id] : []));
  const line = ids.join();

  useEffect(() => {
    kept.set(ids);
  }, [line]);

  const at = items.findIndex((i) => i.kind === "row" && i.row.id === openId);
  useEffect(() => {
    const id = rowsRef.current?.id;
    if (id === undefined || at < 0) return;
    const pane = paneRef.current ? renderer.getElementBounds?.(paneRef.current.id) : null;
    const open = openRef.current ? renderer.getElementBounds?.(openRef.current.id) : null;
    const above = !open || !pane || open.y < pane.y;
    const below = open && pane && open.y + open.height > pane.y + pane.height;
    if (!above && !below) return;

    const [top = 0] = renderer.getListScrollTop?.(id) ?? [];
    const fits = Math.max(1, Math.floor((pane?.height ?? 600) / 74) - 1);
    const down = below || at > top;
    renderer.scrollToItem?.(id, Math.max(0, down ? at - fits + 1 : at - 1));
  }, [at, openId]);

  return (
    <div style={{ ...column, width, flexShrink: 0, height: "100%", gap: 8 }}>
      <BoxHead box={box} count={list.length} />
      <div
        ref={paneRef}
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          borderRadius: look.r.xl,
          backgroundColor: look.surface,
          boxShadow: look.card,
          overflow: "hidden",
        }}
      >
        <BoxState box={box} count={list.length} />
        {list.length > 0 ? (
          <virtual-list
            key={box}
            ref={rowsRef}
            estimatedItemHeight={64}
            style={{ flexGrow: 1, minHeight: 0, padding: 6 }}
          >
            {items.map((item, i) =>
              item.kind === "head" ? (
                <div key={`g:${item.key}`} style={{ width: "100%" }}>
                  <GroupHead
                    at={item.key}
                    label={item.label}
                    depth={item.depth}
                    first={i === 0}
                    rows={under.get(item.key) ?? []}
                    box={box}
                  />
                </div>
              ) : (
                <div
                  key={item.row.id}
                  ref={item.row.id === openId ? openRef : null}
                  style={{ width: "100%" }}
                >
                  <MessageRow
                    row={item.row}
                    more={stack ? threadOf(item.row) : []}
                    mark={
                      mixed || item.row.alias
                        ? accounts.find((a) => a.id === item.row.account)
                        : undefined
                    }
                  />
                </div>
              ),
            )}
            <div key="end" style={{ width: "100%" }}>
              <ListEnd box={box} count={list.length} />
            </div>
          </virtual-list>
        ) : null}
      </div>
    </div>
  );
}
