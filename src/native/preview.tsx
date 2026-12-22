/** @jsxImportSource @gpuix/react */
import { resource } from "@tinkered/core";
import { useData } from "@tinkered/react";

import { hour, sample } from "@/mail/sample";
import { groupLevels, grouping, look as seen, stacked } from "@/ui";
import { dates } from "@/ui/dates";
import { type Arranged, groups } from "@/ui/group";

import { clip, column, looks, row, tried } from "./look";

type Mail = (typeof sample)[number];

const items = resource({
  label: "native.previewRows",
  config: {},
  depends: () => ({ seen, grouping, stacked, dates: dates({}), groups: groups({}) }),
  factory: ({ seen, grouping, stacked, dates, groups }) => {
    const formats = dates.get();
    const { arrange } = groups.get();
    const now = Date.now();
    const by = seen.group ? groupLevels.filter((l) => seen.group.split(",").includes(l)) : grouping;
    const folded = seen.stack ? seen.stack === "on" : stacked;
    const threads = Map.groupBy(sample, (m) => m.t);
    const flat = folded ? [...threads.values()].flatMap((t) => t.slice(0, 1)) : [...sample];

    return {
      now: !(seen.theme || seen.font || seen.group || seen.stack),
      list: arrange(
        flat,
        by.map((level) => (m: Mail) => {
          const label = level === "sender" ? m.from : formats.group(now - m.ago * hour, level);
          return { key: label, label };
        }),
      ).map((item) => ({
        item,
        count: item.kind === "row" && folded ? (threads.get(item.row.t)?.length ?? 1) : 1,
      })),
    };
  },
});

function Rail() {
  const look = useData(tried);
  return (
    <div
      style={{
        ...column,
        flexShrink: 0,
        width: 92,
        gap: 2,
        paddingTop: 12,
        paddingLeft: 12,
        paddingRight: 6,
        borderRadius: look.r.lg,
        backgroundColor: look.pane,
        boxShadow: look.inner,
      }}
    >
      <text
        style={{
          color: look.warm,
          fontSize: 13,
          lineHeight: 19.5,
          fontWeight: 700,
          fontFamily: look.font,
          paddingBottom: 6,
        }}
      >
        Mail
      </text>
      {["All inboxes", "Inbox", "Sent", "Archive"].map((name, i) => (
        <div
          key={name}
          style={{
            height: 24,
            paddingTop: 3,
            paddingLeft: 8,
            paddingRight: 8,
            borderRadius: look.r.ctl,
            backgroundColor: i === 0 ? look.veil2 : look.shut,
          }}
        >
          <text
            style={{
              ...clip,
              color: i === 0 ? look.fg : look.text2,
              fontSize: 12,
              lineHeight: 18,
              fontWeight: i === 0 ? 700 : 400,
              fontFamily: look.font,
            }}
          >
            {name}
          </text>
        </div>
      ))}
    </div>
  );
}

function Item({ item, count }: { item: Arranged<Mail>; count: number }) {
  const look = useData(tried);
  if (item.kind === "head") {
    return (
      <text
        style={{
          paddingTop: 4,
          paddingBottom: 2,
          paddingLeft: 14,
          color: item.depth === 0 ? look.text3 : look.text2,
          fontSize: 11,
          lineHeight: 16.5,
          fontWeight: item.depth === 0 ? 700 : 600,
          fontFamily: look.font,
        }}
      >
        {item.label}
      </text>
    );
  }

  const m = item.row;
  const on = m.t === "plan";
  const drawn = { ...look.words[m.unread ? "unread" : "read"], fontFamily: look.font };
  return (
    <div
      style={{
        ...column,
        position: "relative",
        flexShrink: 0,
        paddingTop: 5,
        paddingBottom: 5,
        paddingLeft: 14,
        paddingRight: 8,
        borderRadius: look.r.lg,
        backgroundColor: on ? look.veil2 : look.shut,
      }}
    >
      {on ? (
        <div
          style={{
            position: "absolute",
            top: 9,
            bottom: 9,
            left: 5,
            width: 3,
            borderRadius: 2,
            backgroundColor: look.warm,
          }}
        />
      ) : null}
      <div style={{ ...row, gap: 6 }}>
        <text style={{ ...clip, ...drawn }}>{m.from}</text>
        {count > 1 ? (
          <div
            style={{
              height: 13,
              paddingLeft: 5,
              paddingRight: 5,
              borderRadius: look.r.sm,
              backgroundColor: look.veil2,
            }}
          >
            <text style={{ color: look.text2, fontSize: 10, lineHeight: 13, fontWeight: 700 }}>
              {String(count)}
            </text>
          </div>
        ) : null}
      </div>
      <text style={{ ...clip, ...drawn, fontSize: 12, lineHeight: 18 }}>{m.subject}</text>
    </div>
  );
}

function Inbox() {
  const look = useData(tried);
  const { list } = useData(items);
  return (
    <div style={{ ...column, flexGrow: 4, flexBasis: 0, minWidth: 0, paddingTop: 8 }}>
      <text
        style={{
          color: look.text3,
          fontSize: 11,
          lineHeight: 16.5,
          fontWeight: 600,
          fontFamily: look.font,
        }}
      >
        All inboxes · 2 unread
      </text>
      <text
        style={{
          color: look.fg,
          fontSize: 22,
          lineHeight: 24,
          fontWeight: 700,
          fontFamily: look.font,
          paddingBottom: 6,
        }}
      >
        Inbox
      </text>
      <div
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          padding: 6,
          overflow: "hidden",
          borderRadius: look.r.xl,
          backgroundColor: look.surface,
          boxShadow: look.card,
        }}
      >
        {list.map(({ item, count }) => (
          <Item
            key={item.kind === "head" ? `g${item.key}` : item.row.subject}
            item={item}
            count={count}
          />
        ))}
      </div>
    </div>
  );
}

const body = [
  "Hi both — attached is the final draft. Tiếng Việt hiển thị rõ ràng, dấu đầy đủ.",
  "The numbers moved a little since Monday: 1,284 orders, up 12%.",
] as const;

function Reader() {
  const look = useData(tried);
  const words = { fontFamily: look.font, fontSize: 12, lineHeight: 18 };
  return (
    <div
      style={{
        ...column,
        flexGrow: 5,
        flexBasis: 0,
        minWidth: 0,
        borderRadius: look.r.xl,
        backgroundColor: look.up,
        boxShadow: look.lifted,
      }}
    >
      <div style={{ ...column, gap: 8, padding: 16 }}>
        <text style={{ ...words, color: look.fg, fontSize: 15, lineHeight: 22.5, fontWeight: 700 }}>
          Quarterly plan, final draft
        </text>
        <div style={{ ...row, gap: 8 }}>
          <div
            style={{ width: 26, height: 26, borderRadius: look.r.ctl, backgroundColor: look.dim }}
          />
          <text style={{ ...words, color: look.fg, fontWeight: 700 }}>Studio Paper</text>
          <text style={{ ...words, ...clip, color: look.text3, fontSize: 10 }}>
            hello@studio.paper
          </text>
        </div>
        {body.map((line) => (
          <text key={line} style={{ ...words, color: look.text2, fontSize: 13, lineHeight: 19.5 }}>
            {line}
          </text>
        ))}
      </div>
    </div>
  );
}

export function Preview() {
  const look = useData(tried);
  const { now } = useData(items);
  const own = useData(looks);
  return (
    <div
      testId="preview"
      style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0, height: "100%", gap: 6 }}
    >
      <div
        style={{
          display: "flex",
          flexGrow: 1,
          minHeight: 0,
          gap: 6,
          padding: 6,
          borderRadius: look.r.xl,
          backgroundColor: look.canvas,
          boxShadow: own.card,
        }}
      >
        <Rail />
        <Inbox />
        <Reader />
      </div>
      <text style={{ color: own.text3, fontSize: 11, lineHeight: 16.5, fontWeight: 600 }}>
        {now ? "Now" : "Previewing"}
      </text>
    </div>
  );
}
