/** @jsxImportSource @gpuix/react */
import { useController, useData, useRun } from "@tinkered/react";

import { mailBoard } from "@/mail/contract";
import { themeApi, themeBoard } from "@/theme/contract";
import { paletteAt, paletteQuery, ui } from "@/ui";

import { clip, column, row, useLook } from "./look";
import { Icon, type IconName, Label } from "./parts";
import { goTo } from "./place";
import { boxOf, folderIcons, folderNames } from "./rail";

type Item = {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly go: () => void;
};

const path = (...parts: string[]) => `/${parts.map(encodeURIComponent).join("/")}`;

export function Palette() {
  const look = useLook();
  const open = useData(ui.paletteOpen);
  const query = useController(paletteQuery);
  const cursor = useController(paletteAt);
  const text = useData(paletteQuery);
  const at = useData(paletteAt);
  const show = useRun(ui.openPalette);
  const go = useRun(goTo);
  const rail = useRun(ui.toggleRail);
  const theme = useRun(themeApi["theme.choose"]);
  const accounts = useData(mailBoard.accounts.where({}));
  const folders = useData(mailBoard.folders.where({}));
  const themes = useData(themeBoard.themes.where({}));
  if (!open) return null;

  const to = (where: string) => () => go.run({ input: { path: where } });
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const rest: Item[] = [
    { id: "all", label: "All inboxes", icon: "Stack", go: to(path("box", "all")) },
    ...folders.map((f): Item => {
      const email = accounts.find((a) => a.id === f.account)?.email ?? "";
      return {
        id: `box:${boxOf(f)}`,
        label: `${folderNames[f.kind] || f.name} · ${email}`,
        icon: folderIcons[f.kind],
        go: to(path("box", boxOf(f))),
      };
    }),
    { id: "calendar", label: "Calendar", icon: "Calendar", go: to("/calendar") },
    { id: "settings", label: "Settings", icon: "Gear", go: to("/settings/accounts") },
    { id: "rail", label: "Fold the sidebar", icon: "Panel", go: () => rail.run() },
    ...themes.map((t): Item => ({
      id: `theme:${t.name}`,
      label: `Theme: ${t.title}`,
      icon: "Swatch",
      go: () => theme.run({ input: { name: t.name } }),
    })),
  ];
  const search: Item[] = text.trim()
    ? [
        {
          id: "search",
          label: `Search mail for “${text.trim()}”`,
          icon: "Search",
          go: to(path("box", `search:${text.trim()}`)),
        },
      ]
    : [];
  const fits = rest.filter((i) => words.every((w) => i.label.toLowerCase().includes(w)));
  const items = [...search, ...fits].slice(0, 12);
  const chosen = Math.min(at, Math.max(0, items.length - 1));
  const close = () => show.run({ input: { open: false } });
  const pick = (item: Item | undefined) => {
    close();
    item?.go();
  };

  return (
    <anchored fill="window" style={{ backgroundColor: "transparent" }}>
      <div
        onClick={close}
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
              onChange={(event) => {
                query.set(event.value ?? "");
                cursor.set(0);
              }}
              onSubmit={() => pick(items[chosen])}
              onKeyDown={(event) => {
                if (event.key === "escape") close();
                if (event.key === "down") cursor.set(Math.min(items.length - 1, chosen + 1));
                if (event.key === "up") cursor.set(Math.max(0, chosen - 1));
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
              onClick={() => pick(item)}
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
