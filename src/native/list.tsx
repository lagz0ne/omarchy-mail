/** @jsxImportSource @gpuix/react */
import { useController, useData, useResource, useRun } from "@tinkered/react";
import { memo } from "react";

import { type Account, mailApi, mailBoard, type Row } from "@/mail/contract";
import { dismiss, hopeMark, hopes } from "@/mail/hope";
import { ui } from "@/ui";

import { clip, column, row as across, looks } from "./look";
import { AccountFace, Icon, IconKey, Key, Label, TextLink } from "./parts";
import { enterRow, leaveRow } from "./peek";
import { actOnGroup, armBriefly, nearGroup, openMail, place } from "./place";
import { heading, pinned, rows, seats, seeTop } from "./rows";
import { words as phrases } from "./words";

function BoxHead({ box, count }: { box: string; count: number }) {
  const look = useData(looks);
  const { title, above, search: query, asked } = useData(heading({ box }));

  return (
    <div
      style={{
        ...column,
        flexShrink: 0,
        minHeight: 57.5,
        gap: 3,
        paddingTop: 13,
        paddingLeft: 4,
        paddingRight: 8,
      }}
    >
      <Label style={clip}>{query ? `Search · ${count} found` : above}</Label>
      <text style={{ ...clip, color: look.fg, fontSize: 22, lineHeight: 24, fontWeight: 700 }}>
        {query || title}
      </text>
      {query ? <Servers q={asked} /> : null}
    </div>
  );
}

function Servers({ q }: { q: string }) {
  const states = useData(mailBoard.searches.where({ q }));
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
  const arm = useRun(armBriefly);

  return armed ? (
    <Key id={`trash-sure-${label}`} as="on" icon="Trash" onClick={onSure}>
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
  const mark = useRun(hopeMark);
  const act = useRun(actOnGroup);
  const ids = rows.map((r) => r.id);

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
        onClick={() => act.run({ input: { ids, box, action: "archive" } })}
      />
      <TrashAll
        at={at}
        label={label}
        count={ids.length}
        onSure={() => act.run({ input: { ids, box, action: "trash" } })}
      />
    </div>
  );
}

function GroupHead({
  depth,
  first,
  ...group
}: Group & { readonly depth: number; readonly first: boolean }) {
  const look = useData(looks);
  const away = useData(hopes, (h) => h.away);
  const near = useData(nearGroup) === group.at;
  const hover = useController(nearGroup);
  const { label, rows } = group;
  const left = rows.filter((r) => !away[r.id]);
  const top = depth === 0;
  if (rows.length > 0 && left.length === 0) return null;

  return (
    <div
      testId={`group-${label}`}
      onMouseEnter={() => hover.set(group.at)}
      onMouseLeave={() => hover.update((at) => (at === group.at ? "" : at))}
      style={{
        ...across,
        width: "100%",
        gap: 2,
        height: 26.5,
        paddingTop: 2,
        marginTop: top && !first ? 10 : 0,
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

type RowInk = { readonly unread: boolean; readonly words: Words };

type Words = {
  readonly color: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: number;
};

function Count({ n }: { n: number }) {
  const look = useData(looks);
  if (n < 2) return null;
  return (
    <div
      style={{
        pointerEvents: "none",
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

function RowTop({
  row,
  count,
  unread,
  on,
  words,
}: RowInk & { row: Row; count: number; on: boolean }) {
  const say = useData(phrases({}));
  const look = useData(looks);
  const starred = useData(hopes, (h) => h.starred[row.id] ?? row.starred);
  return (
    <div style={{ ...across, width: "100%", gap: 6 }}>
      <text style={{ ...clip, ...words }}>{row.fromName || row.fromAddr}</text>
      <Count n={count} />
      {starred ? <Icon name="Star" size={12} color={look.hue.starred} /> : null}
      <div style={{ flexGrow: 1 }} />
      <text
        style={{
          flexShrink: 0,
          paddingLeft: 6,
          color: unread ? look.warm : on ? look.text2 : look.text3,
          fontSize: 11,
          lineHeight: 16.5,
          fontWeight: words.fontWeight,
        }}
      >
        {say.when(row.date)}
      </text>
    </div>
  );
}

function RowMark({ account, alias }: { account: Account; alias: string }) {
  const look = useData(looks);
  const own = alias.slice(0, alias.indexOf("@"));
  return (
    <div
      style={{
        pointerEvents: "none",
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
  const look = useData(looks);
  return (
    <div style={{ ...across, width: "100%", gap: 4 }}>
      {row.attach ? <Icon name="Clip" size={12} color={look.text3} /> : null}
      <text style={{ ...clip, ...words, flexGrow: 1, flexBasis: 0 }}>
        {row.subject || "(no subject)"}
      </text>
      {mark ? <RowMark account={mark} alias={row.alias} /> : null}
    </div>
  );
}

function OpenBar() {
  const look = useData(looks);
  return (
    <div
      style={{
        pointerEvents: "none",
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
  const look = useData(looks);
  const open = useRun(openMail);
  const enter = useRun(enterRow);
  const leave = useRun(leaveRow);
  const all = more.length > 0 ? more : [row];
  const on = useData(place, (p) => all.some((m) => m.id === p.id));
  const leaving = useData(hopes, (h) => all.every((m) => h.away[m.id]));
  const unread = useData(hopes, (h) => all.some((m) => h.unread[m.id] ?? m.unread));
  const words = look.words[unread ? "unread" : "read"];
  if (leaving) return null;

  return (
    <div style={{ width: "100%", paddingTop: 2 }}>
      <div
        testId={`row-${row.id}`}
        onMouseEnter={() => enter.run({ input: { id: row.id, on } })}
        onMouseLeave={() => leave.run({ input: { id: row.id } })}
        onClick={() => open.run({ input: { id: row.id } })}
        style={{
          ...column,
          position: "relative",
          width: "100%",
          height: row.snippet ? 74 : 56,
          paddingTop: 8,
          paddingBottom: 9,
          paddingLeft: 13,
          paddingRight: 13,
          borderRadius: look.r.lg,
          cursor: "pointer",
          userSelect: "none",
          ...look.tint[on ? "on" : "off"],
        }}
      >
        {on ? <OpenBar /> : null}
        <RowTop row={row} count={more.length} unread={unread} on={on} words={words} />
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
  const look = useData(looks);
  return (
    <text style={{ color: look.text3, fontSize: 13, lineHeight: 20, padding: 18 }}>{children}</text>
  );
}

function BoxState({ box, count }: { box: string; count: number }) {
  const { asked } = useData(heading({ box }));
  const state = useData(mailBoard.status(mailBoard.messages.where({ box }, { order: "-date" })));
  const states = useData(mailBoard.searches.where({ q: asked }));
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
  const look = useData(looks);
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

function Pinned({ box }: { box: string }) {
  const look = useData(looks);
  const head = useData(pinned({ box }));
  if (!head) return null;
  return (
    <div
      testId="pinned"
      style={{ ...column, position: "absolute", top: 0, left: 0, right: 0, pointerEvents: "none" }}
    >
      <div
        style={{
          ...across,
          pointerEvents: "none",
          height: 32,
          paddingTop: 2,
          paddingLeft: 18 + head.depth * 8,
          borderTopLeftRadius: look.r.xl,
          borderTopRightRadius: look.r.xl,
          backgroundColor: look.surface,
        }}
      >
        <Label style={{ fontWeight: 700 }}>{head.label}</Label>
      </div>
      <div
        style={{
          height: 14,
          pointerEvents: "none",
          background: {
            type: "linear-gradient",
            angle: 180,
            stops: [
              { color: look.surface, position: 0 },
              { color: look.surfaceOff, position: 1 },
            ],
          },
        }}
      />
    </div>
  );
}

export function Box({ box }: { box: string }) {
  const look = useData(looks);
  const width = useData(ui.layout, (l) => l.list);
  const accounts = useData(mailBoard.accounts.where({}));
  const { items, count } = useData(rows({ box }));
  const at = useResource(seats);
  const see = useRun(seeTop);
  const mixed = box === "all" || box.startsWith("search:");

  return (
    <div style={{ ...column, width, flexShrink: 0, height: "100%", gap: 8 }}>
      <BoxHead box={box} count={count} />
      <div
        ref={(one) => void (at.pane = one)}
        style={{
          ...column,
          position: "relative",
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
            ref={(one) => void (at.list = one)}
            estimatedItemHeight={64}
            onVisibleRange={() => see.run({ input: { box } })}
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
                    rows={item.rows}
                    box={box}
                  />
                </div>
              ) : (
                <div
                  key={item.row.id}
                  ref={(one) =>
                    void (one ? at.rows.set(item.row.id, one) : at.rows.delete(item.row.id))
                  }
                  style={{ width: "100%" }}
                >
                  <MessageRow
                    row={item.row}
                    more={item.more}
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
              <ListEnd box={box} count={count} />
            </div>
          </virtual-list>
        ) : null}
        <Pinned box={box} />
      </div>
    </div>
  );
}
