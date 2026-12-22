/** @jsxImportSource @gpuix/react */
import { type PublicInstance, useGpuixRequired } from "@gpuix/react";
import { useController, useData, useRun } from "@tinkered/react";
import { memo, useEffect, useRef, useState } from "react";

import { type Account, mailApi, mailBoard, type Row } from "@/mail/contract";
import { dismiss, hopeAct, hopeMark, hopes } from "@/mail/hope";
import { ui } from "@/ui";
import { dates } from "@/ui/dates";
import { groups } from "@/ui/group";

import { type Look, tint, clip, column, row as across, useLook } from "./look";
import { AccountFace, Icon, IconKey, Key, Label, TextLink, whenOf } from "./parts";
import { openMail, order, place, showBox } from "./place";
import { folderNames } from "./rail";

const useBox = (box: string) => {
  const accounts = useData(mailBoard.accounts.where({}));
  const folders = useData(mailBoard.folders.where({}));
  const [accountId = "", folderId = "INBOX"] = box.split("~");
  const own = accounts.find((a) => a.id === accountId);
  const mine = folders.filter((f) => f.account === accountId && f.id === folderId);
  const counted = own ? mine : folders.filter((f) => f.kind === "inbox");
  const unread = counted.reduce((sum, f) => sum + f.unread, 0);
  const special = mine.find((f) => f.kind !== "inbox");
  const { name, email } = own ?? { name: "Inbox", email: "All inboxes" };

  return {
    title: special ? folderNames[special.kind] || special.name : name,
    above: `${email} · ${unread.toLocaleString()} unread`,
  };
};

function BoxHead({ box, count }: { box: string; count: number }) {
  const look = useLook();
  const { title, above } = useBox(box);
  const query = box.startsWith("search:") ? box.slice(7) : "";

  return (
    <div
      style={{ ...column, flexShrink: 0, gap: 2, paddingTop: 15, paddingLeft: 4, paddingRight: 8 }}
    >
      <Label style={clip}>{query ? `Search · ${count} found` : above}</Label>
      <text style={{ ...clip, color: look.fg, fontSize: 22, lineHeight: 26, fontWeight: 700 }}>
        {query || title}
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

type Group = {
  readonly at: string;
  readonly label: string;
  readonly rows: readonly Row[];
  readonly box: string;
};

function TrashAll({
  at,
  label,
  count,
  onSure,
}: {
  at: string;
  label: string;
  count: number;
  onSure: () => void;
}) {
  const armed = useData(ui.armed) === at;
  const arm = useRun(ui.arm);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => arm.run({ input: { key: "" } }), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  return armed ? (
    <Key id={`trash-sure-${label}`} on icon="Trash" onClick={onSure}>
      {`Trash ${count} ${count === 1 ? "mail" : "mails"}?`}
    </Key>
  ) : (
    <IconKey
      id={`trash-all-${label}`}
      size={22}
      icon="Trash"
      onClick={() => arm.run({ input: { key: at } })}
    />
  );
}

function GroupTools({ at, label, rows, box, near }: Group & { near: boolean }) {
  const armed = useData(ui.armed) === at;
  const unread = useData(hopes, (h) => rows.some((r) => h.unread[r.id] ?? r.unread));
  const openId = useData(place, (p) => p.id);
  const mark = useRun(hopeMark);
  const act = useRun(hopeAct);
  const show = useRun(showBox);
  const ids = rows.map((r) => r.id);
  const all = (action: "archive" | "trash") => {
    act.run({ input: { ids, box, action } });
    if (ids.includes(openId)) show.run({ input: { box } });
  };

  return (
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
      <TrashAll at={at} label={label} count={ids.length} onSure={() => all("trash")} />
    </div>
  );
}

function GroupHead({
  depth,
  first,
  ...group
}: Group & { readonly depth: number; readonly first: boolean }) {
  const look = useLook();
  const away = useData(hopes, (h) => h.away);
  const [near, setNear] = useState(false);
  const { label, rows } = group;
  const left = rows.filter((r) => !away[r.id]);
  const top = depth === 0;
  if (rows.length > 0 && left.length === 0) return null;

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
        marginTop: top && !first ? 8 : 0,
        paddingLeft: 12 + depth * 8,
        paddingRight: 6,
        userSelect: "none",
      }}
    >
      <Label
        color={top ? look.text3 : look.text2}
        style={{ ...clip, flexGrow: 1, fontWeight: 700 }}
      >
        {label}
      </Label>
      {left.length > 0 ? <GroupTools {...group} rows={left} near={near} /> : null}
    </div>
  );
}

type RowInk = { readonly unread: boolean; readonly words: ReturnType<typeof wordsOf> };

const wordsOf = (look: Look, unread: boolean) =>
  ({
    color: unread ? look.fg : look.text2,
    fontSize: 13,
    lineHeight: 19.5,
    fontWeight: unread ? 700 : 400,
  }) as const;

function Count({ n }: { n: number }) {
  const look = useLook();
  if (n < 2) return null;
  return (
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
        {String(n)}
      </text>
    </div>
  );
}

function RowTop({ row, count, unread, words }: RowInk & { row: Row; count: number }) {
  const look = useLook();
  const starred = useData(hopes, (h) => h.starred[row.id] ?? row.starred);
  return (
    <div style={{ ...across, width: "100%", gap: 6 }}>
      <text style={{ ...clip, ...words }}>{row.fromName || row.fromAddr}</text>
      <Count n={count} />
      {starred ? <Icon name="Star" size={12} color={look.warm} /> : null}
      <div style={{ flexGrow: 1 }} />
      <text
        style={{
          flexShrink: 0,
          paddingLeft: 6,
          color: unread ? look.warm : look.text3,
          fontSize: 11,
          lineHeight: 16.5,
          fontWeight: words.fontWeight,
        }}
      >
        {whenOf(row.date)}
      </text>
    </div>
  );
}

function RowMark({ account, alias }: { account: Account; alias: string }) {
  const look = useLook();
  const own = alias.slice(0, alias.indexOf("@"));
  return (
    <div
      style={{
        ...across,
        flexShrink: 0,
        gap: 5,
        paddingRight: own ? 6 : 0,
        borderRadius: 4,
        backgroundColor: own ? look.veil1 : look.shut,
      }}
    >
      <AccountFace account={account} size={14} />
      {own ? <Label>{own}</Label> : null}
    </div>
  );
}

function RowSubject({
  row,
  words,
  mark,
}: Omit<RowInk, "unread"> & {
  row: Row;
  mark: Account | undefined;
}) {
  const look = useLook();
  return (
    <div style={{ ...across, width: "100%", gap: 6 }}>
      {row.attach ? <Icon name="Clip" size={12} color={look.text3} /> : null}
      <text style={{ ...clip, ...words, flexGrow: 1, flexBasis: 0 }}>
        {row.subject || "(no subject)"}
      </text>
      {mark ? <RowMark account={mark} alias={row.alias} /> : null}
    </div>
  );
}

function OpenBar() {
  const look = useLook();
  return (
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
  const words = wordsOf(look, unread);
  if (leaving) return null;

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
          ...tint(look, on),
        }}
      >
        {on ? <OpenBar /> : null}
        <RowTop row={row} count={more.length} unread={unread} words={words} />
        <RowSubject row={row} words={words} mark={mark} />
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

type Span = { readonly y: number; readonly height: number };

const sideOf = (row: Span | null | undefined, pane: Span | null | undefined) => {
  if (!row || !pane) return "unseen";
  if (row.y < pane.y) return "above";
  return row.y + row.height > pane.y + pane.height ? "below" : "seen";
};

const rowGuess = 74;

const unmeasured = { height: 600 };

const landing = (
  side: string,
  at: number,
  [top = 0]: readonly number[],
  { height }: Pick<Span, "height">,
) => {
  const fits = Math.max(1, Math.floor(height / rowGuess) - 1);
  const down = side === "below" || (side === "unseen" && at > top);
  return Math.max(0, down ? at - fits + 1 : at - 1);
};

const useFollow = (at: number, openId: string) => {
  const renderer = useGpuixRequired();
  const rowsRef = useRef<PublicInstance | null>(null);
  const openRef = useRef<PublicInstance | null>(null);
  const paneRef = useRef<PublicInstance | null>(null);
  const boundsOf = (one: PublicInstance | null) =>
    one ? renderer.getElementBounds?.(one.id) : null;

  useEffect(() => {
    const list = rowsRef.current;
    const pane = boundsOf(paneRef.current);
    const side = sideOf(boundsOf(openRef.current), pane);
    if (!list || at < 0 || side === "seen") return;

    const tops = renderer.getListScrollTop?.(list.id) ?? [];
    renderer.scrollToItem?.(list.id, landing(side, at, tops, pane ?? unmeasured));
  }, [at, openId]);

  return { rowsRef, openRef, paneRef };
};

const levelOf = (level: string, day: (at: number) => string) => (m: Row) => {
  if (level === "sender") return { key: m.fromAddr.toLowerCase(), label: m.fromName || m.fromAddr };
  const label = day(m.date);
  return { key: label, label };
};

const useRows = (box: string) => {
  const list = useData(mailBoard.messages.where({ box }, { order: "-date" }));
  const formats = useData(dates);
  const by = useData(ui.grouping);
  const stack = useData(ui.stacked);
  const { arrange, gather } = useData(groups);
  const levels = box.startsWith("search:") ? [] : by;
  const threads = Map.groupBy(list, (m) => `${m.account}|${m.thread}`);
  const threadOf = (m: Row) => threads.get(`${m.account}|${m.thread}`) ?? [];
  const flat = stack ? [...threads.values()].flatMap((t) => t.slice(0, 1)) : list;
  const items = arrange(
    flat,
    levels.map((level) =>
      levelOf(level, (at) => (level === "sender" ? "" : formats.group(at, level))),
    ),
  );

  return {
    items,
    count: list.length,
    under: gather(items, (m) => (stack ? threadOf(m) : [m])),
    moreOf: (m: Row) => (stack ? threadOf(m) : []),
  };
};

export function Box({ box }: { box: string }) {
  const look = useLook();
  const width = useData(ui.layout, (l) => l.list);
  const accounts = useData(mailBoard.accounts.where({}));
  const { items, count, under, moreOf } = useRows(box);
  const away = useData(hopes, (h) => h.away);
  const kept = useController(order);
  const openId = useData(place, (p) => p.id);
  const mixed = box === "all" || box.startsWith("search:");
  const markOf = (m: Row) =>
    mixed || m.alias ? accounts.find((a) => a.id === m.account) : undefined;
  const ids = items.flatMap((i) => (i.kind === "row" && !away[i.row.id] ? [i.row.id] : []));

  useEffect(() => {
    kept.set(ids);
  }, [ids.join()]);

  const at = items.findIndex((i) => i.kind === "row" && i.row.id === openId);
  const { rowsRef, openRef, paneRef } = useFollow(at, openId);

  return (
    <div style={{ ...column, width, flexShrink: 0, height: "100%", gap: 8 }}>
      <BoxHead box={box} count={count} />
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
        <BoxState box={box} count={count} />
        {count > 0 ? (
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
                  <MessageRow row={item.row} more={moreOf(item.row)} mark={markOf(item.row)} />
                </div>
              ),
            )}
            <div key="end" style={{ width: "100%" }}>
              <ListEnd box={box} count={count} />
            </div>
          </virtual-list>
        ) : null}
      </div>
    </div>
  );
}
