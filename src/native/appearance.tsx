/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";
import type { ReactNode } from "react";

import { type Swatch as Theme, themeApi, themeBoard } from "@/theme/contract";
import { dateSteps, type GroupChoice, type GroupItem, ui } from "@/ui";

import { dragGroup, dropGroup, endLook, grabGroup, pickGroup } from "./forms";
import { column, families, looks, row } from "./look";
import { Icon, type IconName, Label } from "./parts";
import { place, showScreen } from "./place";
import { Preview } from "./preview";

const parts: readonly (readonly [string, string, IconName])[] = [
  ["theme", "Theme", "Swatch"],
  ["font", "Font", "Type"],
  ["grouping", "Grouping", "Group"],
  ["conversations", "Conversations", "Stack"],
];

import { typeface } from "./typefaces.server";

function Parts({ part }: { part: string }) {
  const look = useData(looks);
  const go = useRun(showScreen);

  return (
    <div
      style={{
        ...column,
        flexShrink: 0,
        alignSelf: "flex-start",
        gap: 2,
        padding: 2,
        borderRadius: look.r.lg,
        backgroundColor: look.veil1,
      }}
    >
      {parts.map(([key, name, icon]) => (
        <div
          key={key}
          testId={`part-${key}`}
          role="button"
          aria-label={name}
          onClick={() => go.run({ input: { screen: "settings", tab: "appearance", part: key } })}
          style={{
            ...row,
            width: 30,
            height: 30,
            justifyContent: "center",
            borderRadius: look.r.md,
            cursor: "pointer",
            ...look.segment[part === key ? "on" : "off"].box,
          }}
        >
          <Icon name={icon} size={16} color={part === key ? look.fg : look.text2} />
        </div>
      ))}
    </div>
  );
}

function Gallery({ label, children }: { label: string; children: ReactNode }) {
  const look = useData(looks);

  return (
    <div
      testId="gallery"
      style={{
        ...column,
        flexShrink: 0,
        width: 124,
        height: "100%",
        gap: 6,
        paddingLeft: 6,
        paddingRight: 6,
        paddingBottom: 6,
        overflowX: "hidden",
        overflowY: "scroll",
        scrollbarWidth: 0,
      }}
    >
      <text
        style={{
          flexShrink: 0,
          color: look.text3,
          fontSize: 11,
          lineHeight: 16.5,
          fontWeight: 600,
          paddingBottom: 6,
        }}
      >
        {label}
      </text>
      {children}
    </div>
  );
}

function Tile({
  id,
  name,
  on,
  height = 112,
  tries,
  onTry,
  onPick,
  children,
}: {
  id: string;
  name: string;
  on: boolean;
  height?: number;
  tries?: string;
  onTry?: () => void;
  onPick?: () => void;
  children?: ReactNode;
}) {
  const look = useData(looks);
  const end = useRun(endLook);
  const back = on
    ? { backgroundColor: look.surface, boxShadow: look.card }
    : { backgroundColor: look.raised, hover: { backgroundColor: look.raisedMore } };

  return (
    <div
      testId={id}
      role="button"
      aria-label={name}
      onMouseEnter={onTry}
      onMouseLeave={() => (tries ? end.run({ input: { name: tries } }) : undefined)}
      onClick={onPick}
      style={{
        ...column,
        position: "relative",
        flexShrink: 0,
        width: 112,
        height,
        gap: 6,
        padding: 6,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: look.r.md,
        cursor: "pointer",
        userSelect: "none",
        ...back,
        pointerEvents: onPick ? undefined : "none",
      }}
    >
      {children}
      <text
        style={{
          maxWidth: 100,
          color: look.fg,
          fontSize: 11,
          lineHeight: 13.2,
          fontWeight: 600,
          textAlign: "center",
        }}
      >
        {name}
      </text>
      {on ? (
        <div
          style={{
            position: "absolute",
            top: 7,
            right: 7,
            width: 5,
            height: 5,
            pointerEvents: "none",
            borderRadius: 3,
            backgroundColor: look.warm,
          }}
        />
      ) : null}
    </div>
  );
}

function Bar({
  x,
  y,
  w,
  h,
  color,
  faint = false,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  faint?: boolean;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: w,
        height: h,
        pointerEvents: "none",
        borderRadius: Math.min(h / 2, 3),
        backgroundColor: color,
        opacity: faint ? 0.55 : 1,
      }}
    />
  );
}

function Art({ back, children }: { back?: string; children: ReactNode }) {
  const look = useData(looks);

  return (
    <div
      style={{
        position: "relative",
        flexShrink: 0,
        width: 52,
        height: 34,
        pointerEvents: "none",
        borderRadius: 6,
        overflow: "hidden",
        backgroundColor: back ?? look.shut,
        boxShadow: { ...look.flat, spreadRadius: 1, color: look.soft },
      }}
    >
      {children}
    </div>
  );
}

function Swatch({ theme }: { theme: Theme }) {
  return (
    <Art back={theme.bg}>
      <Bar x={8} y={10} w={21} h={4} color={theme.fg} />
      <Bar x={8} y={19} w={13} h={4} color={theme.accent} />
      <Bar x={36} y={12.5} w={9} h={9} color={theme.warm} />
    </Art>
  );
}

function Themes() {
  const look = useData(looks);
  const list = useData(themeBoard.themes.where({}));
  const choice = useData(themeBoard.themeChoice);
  const choose = useRun(themeApi["theme.choose"]);
  const tryLook = useRun(ui.tryLook);

  return (
    <Gallery label={`Theme · ${list.length} from Omarchy`}>
      <Tile
        id="theme-desktop"
        name="Follow desktop"
        on={choice === "desktop"}
        onTry={() => tryLook.run({ input: {} })}
        onPick={() => choose.run({ input: { name: "desktop" } })}
      >
        <Art>
          <div
            style={{
              width: 52,
              height: 34,
              borderRadius: 6,
              background: {
                type: "linear-gradient",
                angle: 135,
                stops: [
                  { color: look.bg, position: 0.5 },
                  { color: look.fg, position: 0.5 },
                ],
              },
            }}
          />
        </Art>
      </Tile>
      {list.map((t) => (
        <Tile
          key={t.name}
          id={`theme-${t.name}`}
          name={t.title}
          on={choice === t.name}
          tries={t.name}
          onTry={() => tryLook.run({ input: { theme: t.name } })}
          onPick={() => choose.run({ input: { name: t.name } })}
        >
          <Swatch theme={t} />
        </Tile>
      ))}
    </Gallery>
  );
}

function Specimen({ name, family }: { name: string; family: string }) {
  const look = useData(looks);
  const state = useData(typeface({ name }));
  const own = useData(families);
  return (
    <text
      style={{
        color: state === "missing" ? look.text3 : look.fg,
        fontFamily: state === "asked" || name === "system" ? look.font : (own[family] ?? family),
        fontSize: 28,
        lineHeight: 28,
        fontWeight: 400,
      }}
    >
      Aa
    </text>
  );
}

function Fonts() {
  const list = useData(themeBoard.fonts.where({}));
  const choice = useData(themeBoard.fontChoice);
  const choose = useRun(themeApi["font.choose"]);
  const tryLook = useRun(ui.tryLook);
  const failed = choose.data?.kind === "unreachable" ? " · Google Fonts unreachable" : "";

  return (
    <Gallery label={`Font${choose.isPending ? " · loading…" : ""}${failed}`}>
      {list.map((f) => (
        <Tile
          key={f.name}
          id={`font-${f.name}`}
          name={f.family}
          on={choice === f.name}
          tries={f.name}
          onTry={() => tryLook.run({ input: { font: f.name } })}
          onPick={() => choose.run({ input: { name: f.name } })}
        >
          <Specimen name={f.name} family={f.family} />
        </Tile>
      ))}
    </Gallery>
  );
}

const groupNames: Record<GroupItem, string> = {
  date: "By date",
  sender: "By sender",
  none: "None",
};

const groupHeads: Record<GroupChoice, readonly number[]> = {
  day: [0, 2, 4],
  week: [0, 3],
  month: [0],
  sender: [],
  off: [],
};

const lines = [0, 1, 2, 3, 4, 5] as const;

function GroupArt({ by }: { by: GroupChoice }) {
  const look = useData(looks);
  const people = by === "sender";

  return (
    <Art>
      {lines.map((r) => {
        const y = 3.4 + r * 5;
        if (groupHeads[by].includes(r)) {
          return <Bar key={r} x={7.8} y={y} w={13.6} h={2.5} color={look.warm} />;
        }
        return (
          <Bar
            key={r}
            x={people ? 14.6 : 7.8}
            y={y}
            w={people ? 29.5 : 36.3}
            h={2.5}
            color={look.text3}
            faint
          />
        );
      })}
      {people
        ? [0, 3].map((r) => (
            <Bar key={`p${r}`} x={8} y={2.6 + r * 5} w={4} h={4} color={look.warm} />
          ))
        : null}
    </Art>
  );
}

function Steps({ step }: { step: (typeof dateSteps)[number] }) {
  const look = useData(looks);
  const set = useRun(ui.setDateStep);

  return (
    <div
      style={{
        ...row,
        flexShrink: 0,
        height: 26,
        gap: 2,
        padding: 2,
        borderRadius: look.r.ctl,
        backgroundColor: look.raised,
      }}
    >
      {dateSteps.map((one) => (
        <div
          key={one}
          testId={`step-${one}`}
          role="button"
          aria-label={one}
          onClick={() => set.run({ input: { step: one } })}
          style={{
            ...row,
            flexGrow: 1,
            flexBasis: 0,
            height: 22,
            justifyContent: "center",
            borderRadius: 6,
            cursor: "pointer",
            userSelect: "none",
            ...look.segment[one === step ? "on" : "off"].box,
          }}
        >
          <text
            style={{
              color: one === step ? look.fg : look.text3,
              fontSize: 10,
              lineHeight: 15,
              fontWeight: 600,
            }}
          >
            {{ day: "Day", week: "Week", month: "Month" }[one]}
          </text>
        </div>
      ))}
    </div>
  );
}

function GroupRow({ item, at, none }: { item: GroupItem; at: number; none: number }) {
  const look = useData(looks);
  const { step } = useData(ui.groupOrder);
  const held = useData(ui.groupDrag) === item;
  const pick = useRun(pickGroup);
  const grab = useRun(grabGroup);
  const drag = useRun(dragGroup);
  const drop = useRun(dropGroup);
  const by = item === "date" ? step : item;

  return (
    <div
      testId={`row-${item}`}
      onMouseDown={(e) => grab.run({ input: { item, y: e.y ?? 0 } })}
      onMouseMove={(e) => (held ? drag.run({ input: { item, y: e.y ?? 0 } }) : undefined)}
      onMouseUp={() =>
        void drop.runAsync().then((moved) => (moved ? undefined : pick.run({ input: { item } })))
      }
      style={{
        ...column,
        flexShrink: 0,
        borderRadius: look.r.md,
        cursor: "pointer",
        opacity: at > none ? 0.45 : 1,
        boxShadow: held ? look.float : undefined,
      }}
    >
      {item === "none" ? (
        <div
          testId="group-none"
          style={{
            ...row,
            height: 32,
            justifyContent: "center",
            pointerEvents: "none",
            borderWidth: 1,
            borderStyle: "dashed",
            borderColor: look.veil2,
            borderRadius: look.r.md,
          }}
        >
          <Label>None</Label>
        </div>
      ) : (
        <Tile id={`group-${item}`} name={groupNames[item]} on={at < none} height={84}>
          <GroupArt by={by === "none" ? "off" : by} />
        </Tile>
      )}
    </div>
  );
}

function Grouping() {
  const { order, step } = useData(ui.groupOrder);
  const none = order.indexOf("none");

  return (
    <Gallery label="Drag to order. Rows above None group the list.">
      {order.map((item, at) => (
        <div key={item} style={{ ...column, flexShrink: 0 }}>
          <GroupRow item={item} at={at} none={none} />
          {item === "date" ? <Steps step={step} /> : null}
        </div>
      ))}
    </Gallery>
  );
}

function StackArt({ on }: { on: boolean }) {
  const look = useData(looks);
  const card = {
    position: "absolute",
    height: on ? 9 : 7,
    pointerEvents: "none",
    borderRadius: 2,
    backgroundColor: look.raisedMore,
    boxShadow: { ...look.flat, color: look.text3 },
  } as const;
  if (!on) {
    return (
      <Art>
        {[4.5, 13.5, 22.5].map((y) => (
          <div key={y} style={{ ...card, left: 7.8, top: y, width: 36 }} />
        ))}
      </Art>
    );
  }
  return (
    <Art>
      <div style={{ ...card, left: 12.4, top: 5.7, width: 29.5 }} />
      <div style={{ ...card, left: 10, top: 9, width: 29.5 }} />
      <div style={{ ...card, left: 7.8, top: 12.5, width: 29.5 }} />
      <Bar x={34.6} y={13} w={7.7} h={7.7} color={look.warm} />
    </Art>
  );
}

function Stacking() {
  const on = useData(ui.stacked);
  const set = useRun(ui.setStacked);
  const tryLook = useRun(ui.tryLook);

  return (
    <Gallery label="Conversations">
      <Tile
        id="stack-on"
        name="One per conversation"
        on={on}
        tries="on"
        onTry={() => tryLook.run({ input: { stack: "on" } })}
        onPick={() => set.run({ input: { on: true } })}
      >
        <StackArt on />
      </Tile>
      <Tile
        id="stack-off"
        name="Every mail"
        on={!on}
        tries="off"
        onTry={() => tryLook.run({ input: { stack: "off" } })}
        onPick={() => set.run({ input: { on: false } })}
      >
        <StackArt on={false} />
      </Tile>
    </Gallery>
  );
}

export function Appearance() {
  const part = useData(place, (p) => p.part);

  return (
    <div style={{ display: "flex", flexGrow: 1, minHeight: 0, gap: 12 }}>
      <Parts part={part} />
      {part === "font" ? <Fonts /> : null}
      {part === "grouping" ? <Grouping /> : null}
      {part === "conversations" ? <Stacking /> : null}
      {part === "theme" ? <Themes /> : null}
      <Preview />
    </div>
  );
}
