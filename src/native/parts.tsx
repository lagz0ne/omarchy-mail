/** @jsxImportSource @gpuix/react */
import type { StyleDesc } from "@gpuix/native/host";
import { useData } from "@tinkered/react";
import { memo, type ReactNode } from "react";

import type { Account } from "@/mail/contract";

import { face } from "./faces.server";
import icons from "./icons.json";
import { clip, row, looks } from "./look";
import { origin } from "./origin";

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
        flexShrink: 0,
        backgroundColor: src ? "#ffffff" : look.veil2,
        boxShadow: ring ? { ...look.flat, spreadRadius: 1.5, color: ring } : undefined,
      }}
    >
      {src ? <img src={src} objectFit="cover" style={box} /> : null}
    </div>
  );
});

export function Face({
  address,
  name,
  size,
  radius,
}: {
  address: string;
  name: string;
  size: number;
  radius?: number;
}) {
  const look = useData(looks);
  const query = new URLSearchParams({ n: name.slice(0, 1) });
  const url = `${origin}/api/face/${encodeURIComponent(address.toLowerCase())}?${query}`;
  return <Picture url={url} size={size} radius={radius ?? look.r.face} />;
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
}: {
  icon: IconName;
  onClick: () => void;
  id: string;
  on?: boolean;
  off?: boolean;
  size?: number;
  color?: string;
}) {
  const look = useData(looks);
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
        cursor: off ? "default" : "pointer",
        opacity: off ? 0.4 : 1,
        userSelect: "none",
        hover: off ? undefined : { backgroundColor: look.veil1 },
        active: off ? undefined : { backgroundColor: look.veil2 },
      }}
    >
      <Icon name={icon} color={on ? look.warm : color} />
    </div>
  );
}

export function Key({
  children,
  onClick,
  id,
  hot = false,
  on = false,
  off = false,
  icon,
}: {
  children: string;
  onClick: () => void;
  id: string;
  hot?: boolean;
  on?: boolean;
  off?: boolean;
  icon?: IconName;
}) {
  const look = useData(looks);
  const { ink, back, hover } = look.key[look.keyAt[Number(hot) * 2 + Number(on)] ?? "off"];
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
        borderRadius: look.r.ctl,
        backgroundColor: back,
        userSelect: "none",
        ...state,
      }}
    >
      {icon ? <Icon name={icon} size={13} color={ink} /> : null}
      <text style={{ color: ink, fontSize: 12, lineHeight: 18, fontWeight: 600 }}>{children}</text>
    </div>
  );
}

export function TextLink({
  children,
  onClick,
  id,
}: {
  children: string;
  onClick: () => void;
  id: string;
}) {
  const look = useData(looks);
  return (
    <div testId={id} onClick={onClick} style={{ cursor: "pointer", userSelect: "none", ...clip }}>
      <text style={{ ...clip, color: look.fg, fontSize: 11, lineHeight: 16.5, fontWeight: 600 }}>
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
