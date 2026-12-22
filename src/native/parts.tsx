/** @jsxImportSource @gpuix/react */
import type { StyleDesc } from "@gpuix/native/host";
import { memo, type ReactNode, useEffect, useState } from "react";

import type { Account } from "@/mail/contract";

import icons from "./icons.json";
import { clip, hexOf, row, useLook, type Look } from "./look";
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
  const look = useLook();
  return (
    <svg
      source={icons[name]}
      style={{ width: size, height: size, flexShrink: 0, color: color ?? look.text2 }}
    />
  );
}

const faces = new Map<string, Promise<string>>();

const loadFace = (url: string) => {
  const known = faces.get(url);
  if (known) return known;

  const face = fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`face ${res.status}`);
    if (!res.headers.get("content-type")?.includes("svg")) {
      await res.body?.cancel();
      return url;
    }
    const svg = (await res.text()).replaceAll(
      /oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g,
      (_, l: string, c: string, h: string) => hexOf(Number(l), Number(c), Number(h)),
    );
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  });
  faces.set(url, face);
  face.catch(() => faces.delete(url));
  return face;
};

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
  const look = useLook();
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    loadFace(url).then(
      (face) => live && setSrc(face),
      () => live && setSrc(""),
    );
    return () => {
      live = false;
    };
  }, [url]);

  const box = { width: size, height: size, borderRadius: radius };
  return (
    <div
      style={{
        ...box,
        flexShrink: 0,
        backgroundColor: src ? "#ffffff" : look.veil2,
        boxShadow: ring ? look.ring(ring, 1.5) : undefined,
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
  const look = useLook();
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
  const look = useLook();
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
  const look = useLook();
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

const keyLook = (look: Look, hot: boolean, on: boolean) => {
  if (hot) return { ink: look.bg, back: look.warm, hover: look.warmUp };
  if (on) return { ink: look.warm, back: look.warmSoft, hover: look.veil2 };
  return { ink: look.fg, back: look.veil1, hover: look.veil2 };
};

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
  const look = useLook();
  const { ink, back, hover } = keyLook(look, hot, on);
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
  const look = useLook();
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
  const look = useLook();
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
  const look = useLook();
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

const clocks = {
  time: new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }),
  day: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }),
  year: new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }),
};

export const whenOf = (at: number) => {
  const now = new Date();
  const then = new Date(at);
  if (then.toDateString() === now.toDateString()) return clocks.time.format(then);
  return then.getFullYear() === now.getFullYear()
    ? clocks.day.format(then)
    : clocks.year.format(then);
};
