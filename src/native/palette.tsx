/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";

import { paletteQuery, ui } from "@/ui";

import { column, clip, looks, row } from "./look";
import { Icon, Label } from "./parts";
import { movePick, pickItem, picks, typeQuery } from "./picks";

export function Palette() {
  const look = useData(looks);
  const open = useData(ui.paletteOpen);
  const text = useData(paletteQuery);
  const { items, chosen } = useData(picks({}));
  const show = useRun(ui.openPalette);
  const type = useRun(typeQuery);
  const move = useRun(movePick);
  const pick = useRun(pickItem);
  if (!open) return null;

  return (
    <anchored fill="window" style={{ backgroundColor: "transparent" }}>
      <div
        onClick={() => show.run({ input: { open: false } })}
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          backgroundColor: "#00000055",
        }}
      />
      <div style={{ ...row, width: "100%", justifyContent: "center", paddingTop: 110 }}>
        <div
          testId="palette"
          style={{
            ...column,
            width: 560,
            padding: 6,
            borderRadius: look.r.xl,
            backgroundColor: look.raised,
            boxShadow: look.float,
          }}
        >
          <div style={{ ...row, gap: 10, height: 38, paddingLeft: 10, paddingRight: 10 }}>
            <Icon name="Search" color={look.text3} />
            <input
              testId="palette-input"
              autoFocus
              value={text}
              placeholder="Go to a mailbox, search mail, switch theme…"
              theme={{ caret: look.warm }}
              onChange={(event) => type.run({ input: { text: event.value ?? "" } })}
              onSubmit={() => pick.run({ input: { at: chosen } })}
              onKeyDown={(event) => {
                if (event.key === "escape") show.run({ input: { open: false } });
                if (event.key === "down") move.run({ input: { by: 1 } });
                if (event.key === "up") move.run({ input: { by: -1 } });
              }}
              style={{
                flexGrow: 1,
                minWidth: 0,
                color: look.fg,
                fontSize: 14,
                lineHeight: 20,
                fontFamily: look.font,
              }}
            />
            <Label>esc</Label>
          </div>
          {items.map((item, i) => (
            <div
              key={item.id}
              testId={`pick-${item.id}`}
              onClick={() => pick.run({ input: { at: i } })}
              style={{
                ...row,
                height: 32,
                flexShrink: 0,
                gap: 10,
                paddingLeft: 10,
                paddingRight: 10,
                borderRadius: look.r.ctl,
                cursor: "pointer",
                userSelect: "none",
                backgroundColor: i === chosen ? look.raisedMore : look.shut,
                hover: { backgroundColor: look.raisedMore },
              }}
            >
              <Icon name={item.icon} color={i === chosen ? look.warm : look.text2} />
              <text style={{ ...clip, color: look.fg, fontSize: 13, lineHeight: 20 }}>
                {item.label}
              </text>
            </div>
          ))}
          {items.length === 0 ? <Label style={{ padding: 10 }}>Nothing matches.</Label> : null}
        </div>
      </div>
    </anchored>
  );
}
