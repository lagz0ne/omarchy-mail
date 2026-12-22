/** @jsxImportSource @gpuix/react */
import type { StyleDesc } from "@gpuix/native/host";
import { useController, useData, useRun } from "@tinkered/react";
import { memo, type ReactNode } from "react";

import type { Account } from "@/mail/contract";

import { face } from "./faces.server";
import { menu } from "./forms";
import icons from "./icons.json";
import { clip, column, looks, row } from "./look";
import { origin } from "./origin";
import { enterField, leaveField } from "./place";

export type IconName = keyof typeof icons;

export function Icon({
  name,
  size = 14,
  color,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const look = useData(looks);
  return (
    <svg
      source={icons[name]}
      style={{ width: size, height: size, flexShrink: 0, color: color ?? look.text2 }}
    />
  );
}

const Picture = memo(function Picture({
  url,
  size,
  radius,
  ring,
}: {
  url: string;
  size: number;
  radius: number;
  ring?: string;
}) {
  const look = useData(looks);
  const src = useData(face({ url }));
  const box = { width: size, height: size, borderRadius: radius };
  return (
    <div
      style={{
        ...box,
        pointerEvents: "none",
        flexShrink: 0,
        backgroundColor: src ? "#ffffff" : look.veil2,
        boxShadow: ring ? { ...look.flat, spreadRadius: 1.5, color: ring } : undefined,
      }}
    >
      {src ? <img src={src} objectFit="cover" style={{ ...box, pointerEvents: "none" }} /> : null}
    </div>
  );
});

export function Face({
  address,
  name,
  size,
  radius,
  ring,
}: {
  address: string;
  name: string;
  size: number;
  radius?: number;
  ring?: string;
}) {
  const look = useData(looks);
  const query = new URLSearchParams({ n: name.slice(0, 1) });
  const url = `${origin}/api/face/${encodeURIComponent(address.toLowerCase())}?${query}`;
  return <Picture url={url} size={size} radius={radius ?? look.r.face} ring={ring} />;
}

export function AccountFace({
  account,
  size,
  ring,
}: {
  account: Account;
  size: number;
  ring?: string;
}) {
  const look = useData(looks);
  const query = new URLSearchParams({ kind: "account", p: account.provider, n: account.email });
  const url = `${origin}/api/face/${encodeURIComponent(account.email.toLowerCase())}?${query}`;
  return <Picture url={url} size={size} radius={look.r.face} ring={ring} />;
}

export function IconKey({
  icon,
  onClick,
  id,
  on,
  off,
  size = 26,
  color,
  filled = false,
}: {
  icon: IconName;
  onClick: () => void;
  id: string;
  on?: boolean;
  off?: boolean;
  size?: number;
  color?: string;
  filled?: boolean;
}) {
  const look = useData(looks);
  const ink = on ? look.warm : color;
  const state = off
    ? ({ opacity: 0.4, cursor: "default" } as const)
    : ({
        cursor: "pointer",
        hover: { backgroundColor: look.veil1 },
        active: { backgroundColor: look.veil2 },
      } as const);

  return (
    <div
      testId={id}
      role="button"
      aria-label={id}
      onClick={off ? undefined : onClick}
      style={{
        ...row,
        width: size,
        height: size,
        flexShrink: 0,
        justifyContent: "center",
        borderRadius: look.r.md,
        userSelect: "none",
        backgroundColor: filled ? look.raised : look.shut,
        ...state,
      }}
    >
      <Icon name={icon} color={ink} />
    </div>
  );
}

export function Key({
  children,
  onClick,
  id,
  as = "off",
  off = false,
  icon,
}: {
  children: string;
  onClick: () => void;
  id: string;
  as?: "hot" | "on" | "quiet" | "off";
  off?: boolean;
  icon?: IconName;
}) {
  const look = useData(looks);
  const { ink, back, hover, weight } = look.key[as];
  const state = off
    ? ({ opacity: 0.45, cursor: "default" } as const)
    : ({ opacity: 1, cursor: "pointer", hover: { backgroundColor: hover } } as const);

  return (
    <div
      testId={id}
      role="button"
      aria-label={children}
      onClick={off ? undefined : onClick}
      style={{
        ...row,
        height: 28,
        flexShrink: 0,
        gap: 6,
        paddingLeft: 12,
        paddingRight: 12,
        borderRadius: look.r.md,
        backgroundColor: back,
        userSelect: "none",
        ...state,
      }}
    >
      {icon ? <Icon name={icon} size={13} color={ink} /> : null}
      <text style={{ color: ink, fontSize: 12, lineHeight: 18, fontWeight: weight }}>
        {children}
      </text>
    </div>
  );
}

export function TextLink({
  children,
  onClick,
  id,
  on = false,
}: {
  children: string;
  onClick: () => void;
  id: string;
  on?: boolean;
}) {
  const look = useData(looks);
  return (
    <div testId={id} onClick={onClick} style={{ cursor: "pointer", userSelect: "none", ...clip }}>
      <text
        style={{
          ...clip,
          color: on ? look.warm : look.fg,
          fontSize: 11,
          lineHeight: 16.5,
          fontWeight: 600,
        }}
      >
        {children}
      </text>
    </div>
  );
}

export function Label({
  children,
  color,
  style,
}: {
  children: ReactNode;
  color?: string;
  style?: StyleDesc;
}) {
  const look = useData(looks);
  return (
    <text
      style={{
        color: color ?? look.text3,
        fontSize: 11,
        lineHeight: 16.5,
        fontWeight: 600,
        ...style,
      }}
    >
      {children}
    </text>
  );
}

export function Badge({ children }: { children: string }) {
  const look = useData(looks);
  return (
    <div
      style={{
        pointerEvents: "none",
        ...row,
        flexShrink: 0,
        height: 14,
        paddingLeft: 4,
        paddingRight: 4,
        borderRadius: 4,
        backgroundColor: look.veil1,
      }}
    >
      <text style={{ color: look.fg, fontSize: 9, lineHeight: 14, fontWeight: 700 }}>
        {children}
      </text>
    </div>
  );
}

export function Field({
  id,
  value,
  hint,
  onChange,
  onSubmit,
}: {
  id: string;
  value: string;
  hint: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  const look = useData(looks);
  const enter = useRun(enterField);
  const leave = useRun(leaveField);
  return (
    <div
      style={{
        ...row,
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        height: 28,
        paddingLeft: 8,
        paddingRight: 8,
        borderRadius: look.r.ctl,
        backgroundColor: look.raised,
        boxShadow: look.hairline,
      }}
    >
      <input
        testId={id}
        value={value}
        placeholder={hint}
        theme={{ caret: look.warm }}
        onChange={(event) => onChange(event.value ?? "")}
        onSubmit={onSubmit}
        onFocus={() => enter.run({ input: { id } })}
        onBlur={() => leave.run({ input: { id } })}
        style={{
          flexGrow: 1,
          minWidth: 0,
          color: look.fg,
          fontSize: 12,
          lineHeight: 18,
          fontFamily: look.font,
        }}
      />
    </div>
  );
}

export function Select({
  id,
  value,
  options,
  width,
  onPick,
}: {
  id: string;
  value: string;
  options: readonly (readonly [string, string])[];
  width: number;
  onPick: (value: string) => void;
}) {
  const look = useData(looks);
  const open = useData(menu) === id;
  const seat = useController(menu);
  const name = options.find(([key]) => key === value)?.[1] ?? value;
  return (
    <div style={{ position: "relative", flexShrink: 0, width }}>
      <div
        testId={id}
        role="button"
        aria-label={name}
        onClick={() => seat.set(open ? "" : id)}
        style={{
          ...row,
          height: 28,
          gap: 6,
          paddingLeft: 12,
          paddingRight: 8,
          borderRadius: look.r.ctl,
          backgroundColor: look.raised,
          boxShadow: look.hairline,
          cursor: "pointer",
          userSelect: "none",
        }}
      >
        <text
          style={{
            ...clip,
            flexGrow: 1,
            flexBasis: 0,
            color: look.fg,
            fontSize: 12,
            lineHeight: 18,
          }}
        >
          {name}
        </text>
        <Icon name="Chevron" size={12} color={look.text2} />
      </div>
      {open ? (
        <anchored
          deferred
          side="bottom"
          align="start"
          offset={{ x: 0, y: 4 }}
          style={{ backgroundColor: look.raised, borderRadius: look.r.md }}
        >
          <div
            onMouseDownOutside={() => seat.set("")}
            style={{
              ...column,
              minWidth: width,
              padding: 4,
              borderRadius: look.r.md,
              backgroundColor: look.raised,
              boxShadow: look.float,
            }}
          >
            {options.map(([key, label]) => (
              <div
                key={key}
                testId={`${id}-${key}`}
                role="button"
                aria-label={label}
                onClick={() => onPick(key)}
                style={{
                  flexShrink: 0,
                  paddingTop: 5,
                  paddingBottom: 5,
                  paddingLeft: 8,
                  paddingRight: 8,
                  borderRadius: look.r.ctl,
                  cursor: "pointer",
                  hover: { backgroundColor: look.raisedMore },
                }}
              >
                <text
                  style={{
                    color: key === value ? look.warm : look.fg,
                    fontSize: 12,
                    lineHeight: 18,
                  }}
                >
                  {label}
                </text>
              </div>
            ))}
          </div>
        </anchored>
      ) : null}
    </div>
  );
}

export function Page({ id, head, children }: { id: string; head: ReactNode; children: ReactNode }) {
  const look = useData(looks);
  return (
    <div
      testId={id}
      style={{
        ...column,
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 0,
        height: "100%",
        borderRadius: look.r.xl,
        backgroundColor: look.up,
        boxShadow: look.lifted,
        overflow: "hidden",
      }}
    >
      {head}
      <div style={{ height: 1, flexShrink: 0, backgroundColor: look.soft }} />
      {children}
    </div>
  );
}
